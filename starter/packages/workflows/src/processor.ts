import type { TaskStorePort, PlaybookPort, ApprovalPort, AuditPort, UsagePort } from '../../db/src/ports.js';
import { authorizeRequest, type GuardDeps } from '../../policy/src/guard.js';
import { POLICY_VERSION } from '../../policy/src/registry.js';
import type { Role } from '../../policy/src/roles.js';
import type { SwitchState } from '../../policy/src/switches.js';
import type { MetricsBoard } from '../../observability/src/metrics.js';
import { runModelPipeline } from '../../models/src/pipeline.js';
import type { ClassificationProvider, DraftProvider } from '../../models/src/providers.js';
import { resolveOfficialAnswer, revalidateOfficialAnswer } from '../../knowledge/src/assurance.js';
import { retrieve } from '../../knowledge/src/retrieval.js';
import type { SafeSender } from '../../telegram/src/sender.js';
import type { BudgetLedger } from '../../policy/src/budget.js';
import type { RateLimiter } from '../../policy/src/rateLimit.js';

export interface TaskMessage {
  text: string;
  chatId: string;
  updateId: number;
}

/** Minimal message source: only the excerpt needed for this task (retention-aware). */
export interface MessageSource {
  get(taskId: string): TaskMessage | null;
}

export class MapMessageSource implements MessageSource {
  private m = new Map<string, TaskMessage>();
  set(taskId: string, msg: TaskMessage): void {
    this.m.set(taskId, msg);
  }
  get(taskId: string): TaskMessage | null {
    return this.m.get(taskId) ?? null;
  }
}

export interface ProcessorSettings {
  autoReplyEnabled: boolean;
  responseStyle: string;
  processorRole: Role;
  processorId: string;
  /** Official-only supervised mode prohibits generic model fallback. */
  assuranceOnly?: boolean;
}

export interface ProcessorCtx {
  store: TaskStorePort;
  playbooks: PlaybookPort;
  approvals: ApprovalPort;
  audit: AuditPort;
  usage: UsagePort;
  budgets: BudgetLedger;
  switches: SwitchState;
  guardDeps: GuardDeps;
  limiter: RateLimiter;
  sender: SafeSender;
  classifier: ClassificationProvider;
  classifierFallback: ClassificationProvider;
  drafter: DraftProvider;
  messages: MessageSource;
  metrics: MetricsBoard;
  settings: ProcessorSettings;
}

export type ProcessOutcome =
  { done: true; state: string; detail: string } | { done: false; reason: 'busy' | 'not_found' | 'terminal' };

/**
 * Bounded task processor: claim -> gate -> classify/retrieve/draft -> authorize ->
 * send-or-propose -> audit/usage/metrics. Draft-first default: auto-send only when
 * explicitly enabled AND the action is allowlisted AND grounded.
 */
export async function processTask(
  taskId: string,
  workerId: string,
  ctx: ProcessorCtx,
  now = Date.now()
): Promise<ProcessOutcome> {
  const task = await ctx.store.getTask(taskId);
  if (!task) return { done: false, reason: 'not_found' };
  if (['completed', 'ignored', 'rejected', 'failed'].includes(task.state))
    return { done: false, reason: 'terminal' };

  const claimed = await ctx.store.claimTask(taskId, workerId, now);
  if (!claimed) return { done: false, reason: 'busy' };
  const started = now;
  const tenantId = claimed.tenantId;

  const block = async (detail: string, errorCode: string): Promise<ProcessOutcome> => {
    try {
      await ctx.store.transitionTask(taskId, 'ignored', now, errorCode);
    } catch {
      /* already terminal */
    }
    await ctx.audit.record({
      tenantId,
      actorType: 'system',
      actorId: 'processor',
      action: 'process_task',
      policyVersion: POLICY_VERSION,
      outcome: 'blocked',
      createdAt: now,
    });
    ctx.metrics.recordOutcome({ state: 'ignored', blocked: true, escalated: true, latencyMs: 0 });
    return { done: true, state: 'ignored', detail };
  };

  try {
    ctx.switches.checkExecutable(tenantId);
  } catch {
    return block('kill_switch_or_pause', 'blocked:switch');
  }

  const rl = ctx.limiter.check(['process', tenantId], now);
  if (!rl.allowed) {
    await ctx.store.scheduleRetry(taskId, now, 'rate_limited');
    return { done: true, state: 'retry_wait', detail: 'rate_limited' };
  }

  const msg = ctx.messages.get(taskId);
  if (!msg) {
    await ctx.store.transitionTask(taskId, 'ignored', now, 'missing_context');
    return { done: true, state: 'ignored', detail: 'missing_context' };
  }

  const official = resolveOfficialAnswer(msg.text, await ctx.playbooks.allForTenant(tenantId), tenantId, now);
  if (official.status === 'hold' || (official.status === 'unmatched' && ctx.settings.assuranceOnly)) {
    return block(
      official.status === 'hold' ? official.reason : 'unmatched_official_topic',
      'assurance:' + (official.status === 'hold' ? official.reason : 'unmatched')
    );
  }
  if (official.status === 'ready') {
    // Even if legacy automatic replies are enabled, official answers always require human review.
    const args = { chatId: msg.chatId, text: official.text, evidence: official.evidence };
    if (!revalidateOfficialAnswer(args, await ctx.playbooks.allForTenant(tenantId), tenantId, now))
      return block('official_answer_changed', 'assurance:changed');
    await ctx.approvals.create({ tenantId, taskId, action: 'reply_approved_faq', proposedArgs: args, now });
    await ctx.store.transitionTask(taskId, 'needs_approval', now);
    await ctx.audit.record({
      tenantId,
      actorType: 'agent',
      actorId: 'processor',
      action: 'official_answer_proposed',
      policyVersion: POLICY_VERSION,
      outcome: 'proposed',
      sourceUpdateId: msg.updateId,
      createdAt: now,
    });
    ctx.metrics.recordOutcome({ state: 'needs_approval', draft: true, costUsd: 0, latencyMs: 0 });
    return { done: true, state: 'needs_approval', detail: 'official_answer_proposed' };
  }
  const retrieval = retrieve(
    msg.text,
    (await ctx.playbooks.approvedForTenant(tenantId)).filter(
      (e) => !e.officialFact && e.category !== 'official'
    ),
    tenantId
  );
  const knowledge = retrieval.results.map((r) => ({
    title: r.entry.title,
    content: r.entry.content,
    sourceId: r.entry.id,
  }));

  const pipe = await runModelPipeline({
    tenantId,
    taskId,
    messageText: msg.text,
    ruleSummaries: [],
    knowledge,
    recentContext: [],
    responseStyle: ctx.settings.responseStyle,
    classifier: ctx.classifier,
    classifierFallback: ctx.classifierFallback,
    drafter: ctx.drafter,
    budgets: ctx.budgets,
    usage: ctx.usage,
    caps: { maxCalls: 2, maxOutputTokens: 350, timeoutMs: 8000 },
    now,
  });
  const cost = (await ctx.usage.forTenant(tenantId))
    .filter((u) => u.taskId === taskId)
    .reduce((s, u) => s + u.estimatedCostUsd, 0);

  if (!pipe.draft) {
    await ctx.store.transitionTask(taskId, 'ignored', now, pipe.reason);
    await ctx.audit.record({
      tenantId,
      actorType: 'agent',
      actorId: 'processor',
      action: 'process_task',
      policyVersion: POLICY_VERSION,
      outcome: 'blocked',
      createdAt: now,
    });
    ctx.metrics.recordOutcome({
      state: 'ignored',
      abstained: pipe.reason === 'no_approved_knowledge',
      escalated: true,
      costUsd: cost,
      latencyMs: 0,
    });
    return { done: true, state: 'ignored', detail: pipe.reason };
  }

  // Punitive/sensitive intents always become human-reviewed proposals, never auto-sends.
  const wantsAuto =
    ctx.settings.autoReplyEnabled && pipe.classification.intent === 'support' && !pipe.escalate;
  if (wantsAuto) {
    const decision = authorizeRequest(
      {
        tenantId,
        userId: ctx.settings.processorId,
        role: ctx.settings.processorRole,
        action: 'reply_approved_faq',
        autoReplyEnabled: true,
      },
      ctx.guardDeps
    );
    if (decision.allowed) {
      try {
        await ctx.sender.sendOnce({
          intentKey: `task:${taskId}:reply`,
          tenantId,
          taskId,
          action: 'reply_approved_faq',
          request: { chatId: msg.chatId, text: pipe.draft.responseText },
          requesterRole: ctx.settings.processorRole,
          requesterId: ctx.settings.processorId,
          autoReplyEnabled: true,
          sourceUpdateId: msg.updateId,
          now,
        });
        await ctx.store.transitionTask(taskId, 'completed', now);
        ctx.metrics.recordOutcome({
          state: 'completed',
          autoReply: true,
          costUsd: cost,
          latencyMs: Date.now() - started,
        });
        return { done: true, state: 'completed', detail: 'auto_reply_sent' };
      } catch (e) {
        const message = e instanceof Error ? e.message : 'send_failed';
        if (message.startsWith('ambiguous_send')) {
          await ctx.store.scheduleRetry(taskId, now, 'ambiguous_send');
          return { done: true, state: 'retry_wait', detail: 'ambiguous_send' };
        }
        await ctx.store.scheduleRetry(taskId, now, 'send_failed');
        return { done: true, state: 'retry_wait', detail: 'send_failed' };
      }
    }
  }

  // Draft-first: create a scoped approval for human review, park the task.
  const approval = await ctx.approvals.create({
    tenantId,
    taskId,
    action: 'reply_approved_faq',
    proposedArgs: { chatId: msg.chatId, text: pipe.draft.responseText },
    now,
  });
  void approval;
  await ctx.store.transitionTask(taskId, 'needs_approval', now);
  await ctx.audit.record({
    tenantId,
    actorType: 'agent',
    actorId: 'processor',
    action: 'draft_proposed',
    policyVersion: POLICY_VERSION,
    outcome: 'proposed',
    sourceUpdateId: msg.updateId,
    createdAt: now,
  });
  ctx.metrics.recordOutcome({
    state: 'needs_approval',
    draft: true,
    escalated: pipe.escalate,
    costUsd: cost,
    latencyMs: Date.now() - started,
  });
  return { done: true, state: 'needs_approval', detail: 'draft_proposed' };
}
