import type { TaskState } from '../../domain/src/types.js';
import type { StoredTask, StoredUpdate, ConnectionRecord } from './store.js';
import type { OfficialFact } from '../../knowledge/src/assurance.js';
import type { PlaybookEntry, EntryVersion } from '../../knowledge/src/playbook.js';
import type { ApprovalRecord, ApprovalStatus } from '../../policy/src/approvals.js';
import type { AuditEntry, AuditOutcome } from '../../observability/src/audit.js';
import type { UsageRecord } from '../../observability/src/usage.js';

/** Sync in-memory stores and async Neon stores both satisfy these ports. */
export type Maybe<T> = T | Promise<T>;

export interface TaskStorePort {
  resolveTenant(botId: string, chatId: string): Maybe<ConnectionRecord | null>;
  insertUpdate(args: {
    tenantId: string;
    botId: string;
    updateId: number;
    chatId: string;
    payloadHash: string;
    now: number;
  }): Maybe<{ row: StoredUpdate; duplicate: boolean }>;
  createTask(args: {
    tenantId: string;
    updateRowId: string | null;
    taskType: string;
    idempotencyKey: string;
    now: number;
  }): Maybe<{ task: StoredTask; duplicate: boolean }>;
  getTask(id: string): Maybe<StoredTask | null>;
  getTaskScoped(tenantId: string, id: string): Maybe<StoredTask | null>;
  transitionTask(id: string, to: TaskState, now: number, errorCode?: string): Maybe<StoredTask>;
  claimTask(id: string, workerId: string, now: number, leaseMs?: number): Maybe<StoredTask | null>;
  scheduleRetry(id: string, now: number, errorCode: string): Maybe<StoredTask>;
  sweep(now: number): Maybe<{ requeued: number; deadLettered: number; leaseReleased: number }>;
  listByStateScoped(tenantId: string, state: TaskState): Maybe<StoredTask[]>;
  listByState(state: TaskState): Maybe<StoredTask[]>;
}

export interface PlaybookPort {
  create(args: {
    tenantId: string;
    title: string;
    content: string;
    category?: string;
    source?: string;
    officialFact?: OfficialFact;
    createdBy?: string | null;
    now?: number;
  }): Maybe<PlaybookEntry>;
  approve(tenantId: string, id: string, approver: string, now?: number): Maybe<PlaybookEntry>;
  edit(
    tenantId: string,
    id: string,
    editor: string,
    patch: { title?: string; content?: string },
    now?: number
  ): Maybe<PlaybookEntry>;
  get(tenantId: string, id: string): Maybe<PlaybookEntry | null>;
  archive(tenantId: string, id: string, actor: string, now?: number): Maybe<PlaybookEntry>;
  allForTenant(tenantId: string): Maybe<PlaybookEntry[]>;
  approvedForTenant(tenantId: string): Maybe<PlaybookEntry[]>;
  versionsFor?(tenantId: string, id: string): Maybe<EntryVersion[]>;
}

export interface ApprovalPort {
  create(args: {
    tenantId: string;
    taskId: string;
    action: string;
    proposedArgs: Record<string, unknown>;
    ttlMs?: number;
    now?: number;
  }): Maybe<ApprovalRecord>;
  get(tenantId: string, id: string): Maybe<ApprovalRecord | null>;
  approve(tenantId: string, id: string, approver: string, role: string, now?: number): Maybe<ApprovalRecord>;
  reject(tenantId: string, id: string, approver: string, role: string, now?: number): Maybe<ApprovalRecord>;
  consumeForExecution(args: {
    tenantId: string;
    approvalId: string;
    taskId: string;
    action: string;
    actualArgs: Record<string, unknown>;
    now?: number;
  }): Maybe<ApprovalRecord>;
  invalidateApproved(tenantId: string, id: string): Maybe<void>;
  pendingForTenant(tenantId: string): Maybe<ApprovalRecord[]>;
  /** Approved-but-unexecuted rows for the scheduled watcher (any tenant). */
  pendingApproved(): Maybe<ApprovalRecord[]>;
}

export interface AuditPort {
  record(e: {
    tenantId: string;
    actorType: 'agent' | 'manager' | 'system';
    actorId: string;
    action: string;
    policyVersion: string;
    approvalId?: string;
    outcome: AuditOutcome;
    sourceUpdateId?: number;
    createdAt?: number;
  }): Maybe<AuditEntry>;
  forTenant(tenantId: string): Maybe<AuditEntry[]>;
}

export interface UsagePort {
  record(r: {
    tenantId: string;
    taskId: string;
    provider: string;
    model: string;
    callType: 'classification' | 'draft' | 'fallback';
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    latencyMs: number;
    createdAt?: number;
  }): Maybe<UsageRecord>;
  forTenant(tenantId: string): Maybe<UsageRecord[]>;
  totalCostFor(tenantId: string): Maybe<number>;
}

export type { ApprovalStatus };
