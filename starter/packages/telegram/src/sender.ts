import type { ActionType } from '../../domain/src/types.js';
import { authorizeRequest, type GuardDeps } from '../../policy/src/guard.js';
import type { ApprovalPort } from '../../db/src/ports.js';
import { POLICY_VERSION } from '../../policy/src/registry.js';
import type { Role } from '../../policy/src/roles.js';
import type { SwitchState } from '../../policy/src/switches.js';
import type { AuditPort } from '../../db/src/ports.js';
import { canonicalArgs } from '../../policy/src/approvals.js';
import { SendError, type SendMessageRequest, type TelegramPort } from './adapter.js';

export type ExecutionState = 'proposed' | 'authorized' | 'attempted' | 'confirmed' | 'failed' | 'ambiguous';

export interface ExecutionIntent {
  key: string;
  tenantId: string;
  taskId: string;
  action: ActionType;
  state: ExecutionState;
  attempts: number;
  receiptId: string | null;
  updatedAt: number;
}

/**
 * Safe sender: policy -> switches -> approval (if gated) -> idempotent transport.
 * - Unknown/denied actions never reach the transport.
 * - Same intent key never sends twice (duplicate-safe).
 * - Ambiguous timeouts require explicit reconcile; blind retry is refused.
 * - Every transition is audit-logged (tenant-scoped).
 */
export class SafeSender {
  private intents = new Map<string, ExecutionIntent>();
  private intentRequests = new Map<string, string>();

  constructor(
    private transport: TelegramPort,
    private approvals: ApprovalPort,
    private audit: AuditPort,
    private switches: SwitchState,
    private guardDeps: GuardDeps,
    private beforeSend?: (
      tenantId: string,
      request: SendMessageRequest,
      approvalArgs?: Record<string, unknown>
    ) => Promise<void>
  ) {}

  private intentFor(key: string): ExecutionIntent | undefined {
    return this.intents.get(key);
  }

  reconcileAmbiguous(key: string, confirmed: boolean, now = Date.now()): ExecutionIntent {
    const it = this.intents.get(key);
    if (!it) throw new Error('intent_not_found');
    if (it.state !== 'ambiguous') throw new Error(`intent_not_ambiguous:${it.state}`);
    it.state = confirmed ? 'confirmed' : 'failed';
    it.updatedAt = now;
    return it;
  }

  async sendOnce(args: {
    intentKey: string;
    tenantId: string;
    taskId: string;
    action: ActionType;
    request: SendMessageRequest;
    requesterRole: Role;
    requesterId: string;
    approvalId?: string;
    approvalArgs?: Record<string, unknown>;
    autoReplyEnabled?: boolean;
    sourceUpdateId?: number;
    now?: number;
  }): Promise<ExecutionIntent> {
    const now = args.now ?? Date.now();
    if (
      args.approvalId &&
      (!args.approvalArgs ||
        args.approvalArgs.chatId !== args.request.chatId ||
        args.approvalArgs.text !== args.request.text ||
        args.approvalArgs.replyToMessageId !== args.request.replyToMessageId)
    ) {
      throw new Error('approval_transport_mismatch');
    }
    const existing = this.intentFor(args.intentKey);
    if (existing) {
      if (
        existing.tenantId !== args.tenantId ||
        existing.taskId !== args.taskId ||
        existing.action !== args.action ||
        this.intentRequests.get(args.intentKey) !== canonicalArgs({ ...args.request })
      )
        throw new Error('intent_scope_mismatch');
      if (existing.state === 'confirmed') return existing;
      if (existing.state === 'ambiguous') throw new Error('ambiguous_send:reconcile_required');
      if (existing.state === 'attempted') throw new Error('ambiguous_send:reconcile_required');
    }

    // Only message-carrying actions have a transport mapping in this release.
    if (
      args.action !== 'reply_approved_faq' &&
      args.action !== 'welcome_member' &&
      args.action !== 'publish_announcement'
    ) {
      await this.audit.record({
        tenantId: args.tenantId,
        actorType: 'agent',
        actorId: 'sender',
        action: args.action,
        policyVersion: POLICY_VERSION,
        outcome: 'blocked',
        sourceUpdateId: args.sourceUpdateId,
        createdAt: now,
      });
      throw new Error('unsupported_transport:dashboard_only');
    }

    const intent: ExecutionIntent = {
      key: args.intentKey,
      tenantId: args.tenantId,
      taskId: args.taskId,
      action: args.action,
      state: 'proposed',
      attempts: 0,
      receiptId: null,
      updatedAt: now,
    };
    this.intents.set(args.intentKey, intent);
    this.intentRequests.set(args.intentKey, canonicalArgs({ ...args.request }));
    await this.audit.record({
      tenantId: args.tenantId,
      actorType: 'agent',
      actorId: args.requesterId,
      action: args.action,
      policyVersion: POLICY_VERSION,
      approvalId: args.approvalId,
      outcome: 'proposed',
      sourceUpdateId: args.sourceUpdateId,
      createdAt: now,
    });

    const decision = authorizeRequest(
      {
        tenantId: args.tenantId,
        userId: args.requesterId,
        role: args.requesterRole,
        action: args.action,
        autoReplyEnabled: args.autoReplyEnabled ?? false,
        rateScope: ['send', args.tenantId],
      },
      this.guardDeps
    );
    if (!decision.allowed) {
      if (decision.requiresApproval && args.approvalId && args.approvalArgs) {
        await this.approvals.consumeForExecution({
          tenantId: args.tenantId,
          approvalId: args.approvalId,
          taskId: args.taskId,
          action: args.action,
          actualArgs: args.approvalArgs,
          now,
        });
      } else if (decision.requiresApproval) {
        intent.state = 'failed';
        await this.audit.record({
          tenantId: args.tenantId,
          actorType: 'system',
          actorId: 'sender',
          action: args.action,
          policyVersion: POLICY_VERSION,
          approvalId: args.approvalId,
          outcome: 'blocked',
          sourceUpdateId: args.sourceUpdateId,
          createdAt: now,
        });
        throw new Error(`blocked:approval_required:${decision.reason}`);
      } else {
        intent.state = 'failed';
        await this.audit.record({
          tenantId: args.tenantId,
          actorType: 'system',
          actorId: 'sender',
          action: args.action,
          policyVersion: POLICY_VERSION,
          outcome: 'blocked',
          sourceUpdateId: args.sourceUpdateId,
          createdAt: now,
        });
        throw new Error(`blocked:${decision.reason}`);
      }
    }

    this.switches.checkExecutable(args.tenantId);

    intent.state = 'authorized';
    await this.audit.record({
      tenantId: args.tenantId,
      actorType: 'system',
      actorId: 'sender',
      action: args.action,
      policyVersion: POLICY_VERSION,
      approvalId: args.approvalId,
      outcome: 'authorized',
      sourceUpdateId: args.sourceUpdateId,
      createdAt: now,
    });

    intent.attempts += 1;
    intent.state = 'attempted';
    await this.audit.record({
      tenantId: args.tenantId,
      actorType: 'agent',
      actorId: args.requesterId,
      action: args.action,
      policyVersion: POLICY_VERSION,
      approvalId: args.approvalId,
      outcome: 'attempted',
      sourceUpdateId: args.sourceUpdateId,
      createdAt: now,
    });

    try {
      if (this.beforeSend) await this.beforeSend(args.tenantId, args.request, args.approvalArgs);
      const receipt = await this.transport.sendMessage(args.request);
      intent.state = 'confirmed';
      intent.receiptId = receipt.platformMessageId;
      intent.updatedAt = now;
      await this.audit.record({
        tenantId: args.tenantId,
        actorType: 'agent',
        actorId: args.requesterId,
        action: args.action,
        policyVersion: POLICY_VERSION,
        approvalId: args.approvalId,
        outcome: 'confirmed',
        sourceUpdateId: args.sourceUpdateId,
        createdAt: now,
      });
      return intent;
    } catch (e) {
      if (e instanceof SendError && e.kind === 'transient') {
        // Ambiguous: may or may not have been delivered. Do NOT auto-retry.
        intent.state = 'ambiguous';
        intent.updatedAt = now;
        await this.audit.record({
          tenantId: args.tenantId,
          actorType: 'system',
          actorId: 'sender',
          action: args.action,
          policyVersion: POLICY_VERSION,
          approvalId: args.approvalId,
          outcome: 'failed',
          sourceUpdateId: args.sourceUpdateId,
          createdAt: now,
        });
        throw new Error('ambiguous_send:reconcile_required');
      }
      intent.state = 'failed';
      intent.updatedAt = now;
      await this.audit.record({
        tenantId: args.tenantId,
        actorType: 'system',
        actorId: 'sender',
        action: args.action,
        policyVersion: POLICY_VERSION,
        approvalId: args.approvalId,
        outcome: 'failed',
        sourceUpdateId: args.sourceUpdateId,
        createdAt: now,
      });
      throw e;
    }
  }
}
