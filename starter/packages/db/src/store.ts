import type { TaskState } from '../../domain/src/types.js';

export type ConnectionStatus = 'active' | 'paused' | 'disconnected';

export interface StoredUpdate {
  id: string;
  tenantId: string;
  botId: string;
  updateId: number;
  chatId: string;
  payloadHash: string;
  status: string;
  receivedAt: number;
}

export interface StoredTask {
  id: string;
  tenantId: string;
  updateRowId: string | null;
  taskType: string;
  state: TaskState;
  attempts: number;
  idempotencyKey: string;
  errorCode: string | null;
  nextAttemptAt: number | null;
  leaseOwner: string | null;
  leaseExpiresAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export const MAX_TASK_ATTEMPTS = 5;
export const LEASE_MS = 60_000;

const TERMINAL: ReadonlySet<TaskState> = new Set(['completed', 'ignored', 'rejected', 'failed']);

const TRANSITIONS: Record<TaskState, ReadonlySet<TaskState>> = {
  received: new Set(['queued', 'rejected']),
  queued: new Set(['processing', 'ignored', 'rejected']),
  processing: new Set(['needs_approval', 'completed', 'ignored', 'rejected', 'retry_wait', 'failed']),
  needs_approval: new Set(['processing', 'rejected']),
  retry_wait: new Set(['queued', 'failed']),
  completed: new Set([]),
  ignored: new Set([]),
  rejected: new Set([]),
  failed: new Set([]),
};

export function canTransition(from: TaskState, to: TaskState): boolean {
  return TRANSITIONS[from]?.has(to) ?? false;
}

export function computeBackoffMs(attempts: number): number {
  const exp = Math.min(attempts, 6);
  return Math.min(2 ** exp * 1000, 5 * 60 * 1000);
}

/** Deterministic non-crypto hash for payload dedupe display (not security). */
export function hashPayload(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function uuid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export interface ConnectionRecord {
  tenantId: string;
  botId: string;
  chatId: string;
  status: ConnectionStatus;
}

/**
 * In-memory durable-store stand-in. Production uses Neon PostgreSQL with the
 * same constraints: UNIQUE(bot_id, update_id), UNIQUE(idempotency_key), and
 * tenant-scoped queries. This class mirrors those constraints for local/tests.
 */
export class InMemoryStore {
  private updates = new Map<string, StoredUpdate>();
  private tasks = new Map<string, StoredTask>();
  private tasksByKey = new Map<string, string>();
  private connections = new Map<string, ConnectionRecord>();

  addConnection(rec: ConnectionRecord): void {
    this.connections.set(`${rec.botId}:${rec.chatId}`, rec);
  }

  resolveTenant(botId: string, chatId: string): ConnectionRecord | null {
    return this.connections.get(`${botId}:${chatId}`) ?? null;
  }

  insertUpdate(args: {
    tenantId: string;
    botId: string;
    updateId: number;
    chatId: string;
    payloadHash: string;
    now: number;
  }): { row: StoredUpdate; duplicate: boolean } {
    const key = `${args.botId}:${args.updateId}`;
    const existing = this.updates.get(key);
    if (existing) return { row: existing, duplicate: true };
    const row: StoredUpdate = {
      id: uuid(),
      tenantId: args.tenantId,
      botId: args.botId,
      updateId: args.updateId,
      chatId: args.chatId,
      payloadHash: args.payloadHash,
      status: 'received',
      receivedAt: args.now,
    };
    this.updates.set(key, row);
    return { row, duplicate: false };
  }

  createTask(args: {
    tenantId: string;
    updateRowId: string | null;
    taskType: string;
    idempotencyKey: string;
    now: number;
  }): { task: StoredTask; duplicate: boolean } {
    const existingId = this.tasksByKey.get(args.idempotencyKey);
    if (existingId) {
      const t = this.tasks.get(existingId);
      if (t) return { task: t, duplicate: true };
    }
    const now = args.now;
    const task: StoredTask = {
      id: uuid(),
      tenantId: args.tenantId,
      updateRowId: args.updateRowId,
      taskType: args.taskType,
      state: 'received',
      attempts: 0,
      idempotencyKey: args.idempotencyKey,
      errorCode: null,
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    this.tasksByKey.set(args.idempotencyKey, task.id);
    return { task, duplicate: false };
  }

  getTask(id: string): StoredTask | null {
    return this.tasks.get(id) ?? null;
  }

  /** Tenant-scoped access: returns null unless the row belongs to the tenant. */
  getTaskScoped(tenantId: string, id: string): StoredTask | null {
    const t = this.tasks.get(id);
    if (!t || t.tenantId !== tenantId) return null;
    return t;
  }

  getUpdateScoped(tenantId: string, botId: string, updateId: number): StoredUpdate | null {
    const u = this.updates.get(`${botId}:${updateId}`);
    if (!u || u.tenantId !== tenantId) return null;
    return u;
  }

  transitionTask(id: string, to: TaskState, now: number, errorCode?: string): StoredTask {
    const t = this.tasks.get(id);
    if (!t) throw new Error('task_not_found');
    if (!canTransition(t.state, to)) throw new Error(`illegal_transition:${t.state}->${to}`);
    t.state = to;
    t.updatedAt = now;
    if (errorCode !== undefined) t.errorCode = errorCode;
    if (to !== 'processing') {
      t.leaseOwner = null;
      t.leaseExpiresAt = null;
    }
    return t;
  }

  claimTask(id: string, workerId: string, now: number, leaseMs = LEASE_MS): StoredTask | null {
    const t = this.tasks.get(id);
    if (!t) return null;
    if (t.state !== 'queued') return null;
    if (!canTransition('queued', 'processing')) return null;
    t.state = 'processing';
    t.leaseOwner = workerId;
    t.leaseExpiresAt = now + leaseMs;
    t.updatedAt = now;
    return t;
  }

  scheduleRetry(id: string, now: number, errorCode: string): StoredTask {
    const t = this.tasks.get(id);
    if (!t) throw new Error('task_not_found');
    t.attempts += 1;
    t.errorCode = errorCode;
    t.updatedAt = now;
    t.leaseOwner = null;
    t.leaseExpiresAt = null;
    if (t.attempts >= MAX_TASK_ATTEMPTS) {
      if (!canTransition(t.state, 'failed')) throw new Error(`illegal_transition:${t.state}->failed`);
      t.state = 'failed';
      t.nextAttemptAt = null;
    } else {
      if (!canTransition(t.state, 'retry_wait')) throw new Error(`illegal_transition:${t.state}->retry_wait`);
      t.state = 'retry_wait';
      t.nextAttemptAt = now + computeBackoffMs(t.attempts);
    }
    return t;
  }

  /** Sweeper: received->queued handoff is done by publisher; this handles retries, leases, dead-letter. */
  sweep(now: number): { requeued: number; deadLettered: number; leaseReleased: number } {
    let requeued = 0;
    let deadLettered = 0;
    let leaseReleased = 0;
    for (const t of this.tasks.values()) {
      if (TERMINAL.has(t.state)) continue;
      if (t.state === 'retry_wait' && t.nextAttemptAt !== null && t.nextAttemptAt <= now) {
        if (t.attempts >= MAX_TASK_ATTEMPTS) {
          t.state = 'failed';
          t.nextAttemptAt = null;
          t.updatedAt = now;
          deadLettered += 1;
        } else {
          t.state = 'queued';
          t.nextAttemptAt = null;
          t.updatedAt = now;
          requeued += 1;
        }
      } else if (t.state === 'processing' && t.leaseExpiresAt !== null && t.leaseExpiresAt <= now) {
        // Lease expired without completion: release back to queued (at-least-once safe).
        t.state = 'queued';
        t.leaseOwner = null;
        t.leaseExpiresAt = null;
        t.updatedAt = now;
        leaseReleased += 1;
      }
    }
    return { requeued, deadLettered, leaseReleased };
  }

  listFailed(): StoredTask[] {
    return [...this.tasks.values()].filter((t) => t.state === 'failed');
  }

  listByStateScoped(tenantId: string, state: TaskState): StoredTask[] {
    return this.listByState(state).filter((t) => t.tenantId === tenantId);
  }

  listByState(state: TaskState): StoredTask[] {
    return [...this.tasks.values()].filter((t) => t.state === state);
  }

  /** Erasure: removes all rows owned by the tenant (GDPR-style deletion workflow). */
  deleteTenant(tenantId: string): { updates: number; tasks: number; connections: number } {
    let updates = 0;
    let tasks = 0;
    let connections = 0;
    for (const [k, u] of this.updates) {
      if (u.tenantId === tenantId) {
        this.updates.delete(k);
        updates += 1;
      }
    }
    for (const [id, t] of this.tasks) {
      if (t.tenantId === tenantId) {
        this.tasks.delete(id);
        this.tasksByKey.delete(t.idempotencyKey);
        tasks += 1;
      }
    }
    for (const [k, c] of this.connections) {
      if (c.tenantId === tenantId) {
        this.connections.delete(k);
        connections += 1;
      }
    }
    return { updates, tasks, connections };
  }

  count(): { updates: number; tasks: number } {
    return { updates: this.updates.size, tasks: this.tasks.size };
  }
}
