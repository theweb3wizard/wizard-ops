import type { ActionType } from '../../domain/src/types.js';
import { canApprove, type Role } from './roles.js';
import { CRITICAL_ACTIONS, POLICY_VERSION } from './registry.js';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'executed';

export interface ApprovalRecord {
  id: string;
  tenantId: string;
  taskId: string;
  action: ActionType;
  proposedArgs: Record<string, unknown>;
  proposedArgsHash: string;
  status: ApprovalStatus;
  expiresAt: number;
  approvedBy: string | null;
  approverRole: Role | null;
  policyVersion: string;
  createdAt: number;
  decidedAt: number | null;
}

function uuid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `appr-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/** Canonical JSON for exact-args comparison (sorted keys, no secrets logged). */
export function canonicalArgs(args: Record<string, unknown>): string {
  const sortDeep = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortDeep);
    if (value !== null && typeof value === 'object')
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((k) => [k, sortDeep((value as Record<string, unknown>)[k])])
      );
    return value;
  };
  return JSON.stringify(sortDeep(args));
}

export class ApprovalStore {
  private items = new Map<string, ApprovalRecord>();

  create(args: {
    tenantId: string;
    taskId: string;
    action: ActionType;
    proposedArgs: Record<string, unknown>;
    ttlMs?: number;
    now?: number;
  }): ApprovalRecord {
    const now = args.now ?? Date.now();
    const rec: ApprovalRecord = {
      id: uuid(),
      tenantId: args.tenantId,
      taskId: args.taskId,
      action: args.action,
      proposedArgs: args.proposedArgs,
      proposedArgsHash: canonicalArgs(args.proposedArgs),
      status: 'pending',
      expiresAt: now + (args.ttlMs ?? 15 * 60 * 1000),
      approvedBy: null,
      approverRole: null,
      policyVersion: POLICY_VERSION,
      createdAt: now,
      decidedAt: null,
    };
    this.items.set(rec.id, rec);
    return rec;
  }

  get(tenantId: string, id: string): ApprovalRecord | null {
    const r = this.items.get(id);
    if (!r || r.tenantId !== tenantId) return null;
    return r;
  }

  approve(tenantId: string, id: string, approver: string, role: Role, now = Date.now()): ApprovalRecord {
    const r = this.items.get(id);
    if (!r || r.tenantId !== tenantId) throw new Error('approval_not_found');
    if (r.status !== 'pending') throw new Error(`approval_not_pending:${r.status}`);
    if (r.expiresAt <= now) {
      r.status = 'expired';
      throw new Error('approval_expired');
    }
    if (!canApprove(role, r.action)) throw new Error('approval_forbidden_role');
    r.status = 'approved';
    r.approvedBy = approver;
    r.approverRole = role;
    r.decidedAt = now;
    return r;
  }

  reject(tenantId: string, id: string, approver: string, role: Role, now = Date.now()): ApprovalRecord {
    const r = this.items.get(id);
    if (!r || r.tenantId !== tenantId) throw new Error('approval_not_found');
    if (r.status !== 'pending') throw new Error(`approval_not_pending:${r.status}`);
    if (!canApprove(role, r.action)) throw new Error('approval_forbidden_role');
    r.status = 'rejected';
    r.approvedBy = approver;
    r.approverRole = role;
    r.decidedAt = now;
    return r;
  }

  /**
   * Execution-time revalidation: single-use, exact-args, unexpired, same tenant/task.
   * Throws on any mismatch. Marks executed on success.
   */
  consumeForExecution(args: {
    tenantId: string;
    approvalId: string;
    taskId: string;
    action: ActionType;
    actualArgs: Record<string, unknown>;
    now?: number;
  }): ApprovalRecord {
    const now = args.now ?? Date.now();
    const r = this.items.get(args.approvalId);
    if (!r || r.tenantId !== args.tenantId) throw new Error('approval_not_found');
    if (r.status !== 'approved') throw new Error(`approval_not_approved:${r.status}`);
    if (r.expiresAt <= now) {
      r.status = 'expired';
      throw new Error('approval_expired');
    }
    if (r.taskId !== args.taskId) throw new Error('approval_wrong_task');
    if (r.action !== args.action) throw new Error('approval_wrong_action');
    if (canonicalArgs(args.actualArgs) !== r.proposedArgsHash) throw new Error('approval_args_mismatch');
    r.status = 'executed';
    r.decidedAt = now;
    return r;
  }

  invalidateApproved(tenantId: string, id: string): void {
    const record = this.items.get(id);
    if (record?.tenantId === tenantId && record.status === 'approved') record.status = 'rejected';
  }

  pendingForTenant(tenantId: string): ApprovalRecord[] {
    return [...this.items.values()].filter((r) => r.tenantId === tenantId && r.status === 'pending');
  }

  pendingApproved(): ApprovalRecord[] {
    return [...this.items.values()].filter((r) => r.status === 'approved' && r.expiresAt > Date.now());
  }

  deleteTenant(tenantId: string): number {
    let n = 0;
    for (const [id, r] of this.items) {
      if (r.tenantId === tenantId) {
        this.items.delete(id);
        n += 1;
      }
    }
    return n;
  }
}

export { CRITICAL_ACTIONS, POLICY_VERSION };
