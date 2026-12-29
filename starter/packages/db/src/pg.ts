/** Neon PostgreSQL adapters implementing the async ports. Row mappers return shared shapes. */
import {
  canTransition,
  MAX_TASK_ATTEMPTS,
  type StoredTask,
  type StoredUpdate,
  type ConnectionRecord,
} from './store.js';
import type { TaskState } from '../../domain/src/types.js';
import { POLICY_VERSION } from '../../policy/src/registry.js';
import { canApprove, type Role } from '../../policy/src/roles.js';
import { canonicalArgs } from '../../policy/src/approvals.js';
import {
  assertOfficialAnswer,
  validateOfficialFact,
  type OfficialFact,
} from '../../knowledge/src/assurance.js';
import type { PlaybookEntry } from '../../knowledge/src/playbook.js';
import type { ApprovalRecord } from '../../policy/src/approvals.js';
import type { AuditEntry } from '../../observability/src/audit.js';
import type { UsageRecord } from '../../observability/src/usage.js';

export type Sql = (
  strings: TemplateStringsArray,
  ...values: unknown[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
) => Promise<any[]>;

const ms = (v: unknown): number => (v instanceof Date ? v.getTime() : new Date(String(v)).getTime());
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));

function toTask(r: Record<string, unknown>): StoredTask {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    updateRowId: r.update_row_id === null || r.update_row_id === undefined ? null : String(r.update_row_id),
    taskType: String(r.task_type),
    state: String(r.state) as TaskState,
    attempts: num(r.attempts),
    idempotencyKey: String(r.idempotency_key),
    errorCode: (r.error_code as string | null) ?? null,
    nextAttemptAt: r.next_attempt_at ? ms(r.next_attempt_at) : null,
    leaseOwner: (r.lease_owner as string | null) ?? null,
    leaseExpiresAt: r.lease_expires_at ? ms(r.lease_expires_at) : null,
    createdAt: ms(r.created_at),
    updatedAt: ms(r.updated_at),
  };
}

function toUpdate(r: Record<string, unknown>): StoredUpdate {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    botId: String(r.bot_id),
    updateId: num(r.update_id),
    chatId: String(r.chat_id),
    payloadHash: String(r.payload_hash),
    status: String(r.status),
    receivedAt: ms(r.received_at),
  };
}

function toEntry(r: Record<string, unknown>): PlaybookEntry {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    title: String(r.title),
    content: String(r.content),
    category: String(r.category ?? 'general'),
    ...(r.official_fact ? { officialFact: r.official_fact as OfficialFact } : {}),
    source: String(r.source ?? 'manager'),
    status: String(r.status) as PlaybookEntry['status'],
    version: num(r.version),
    createdBy: (r.created_by as string | null) ?? null,
    updatedAt: ms(r.updated_at),
  };
}

function toApproval(r: Record<string, unknown>): ApprovalRecord {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    taskId: String(r.task_id),
    action: String(r.action) as ApprovalRecord['action'],
    proposedArgs: (r.proposed_args as Record<string, unknown>) ?? {},
    proposedArgsHash: canonicalArgs((r.proposed_args as Record<string, unknown>) ?? {}),
    status: String(r.status) as ApprovalRecord['status'],
    expiresAt: ms(r.expires_at),
    approvedBy: (r.approved_by as string | null) ?? null,
    approverRole: null,
    policyVersion: POLICY_VERSION,
    createdAt: ms(r.created_at),
    decidedAt: r.approved_at ? ms(r.approved_at) : null,
  };
}

export class PgTaskStore {
  constructor(private sql: Sql) {}

  async ensureTenant(id: string, name: string): Promise<void> {
    await this.sql`INSERT INTO tenants (id, name) VALUES (${id}, ${name}) ON CONFLICT (id) DO NOTHING`;
  }

  async addConnection(rec: {
    tenantId: string;
    botId: string;
    chatId: string;
    status: string;
  }): Promise<void> {
    await this.sql`INSERT INTO telegram_connections (tenant_id, bot_id, chat_id, status)
      VALUES (${rec.tenantId}, ${rec.botId}, ${rec.chatId}, ${rec.status})
      ON CONFLICT (bot_id, chat_id) DO UPDATE SET status = EXCLUDED.status, tenant_id = EXCLUDED.tenant_id`;
  }

  async resolveTenant(botId: string, chatId: string): Promise<ConnectionRecord | null> {
    const rows = await this
      .sql`SELECT tenant_id, status FROM telegram_connections WHERE bot_id = ${botId} AND chat_id = ${chatId} LIMIT 1`;
    const r = rows[0] as { tenant_id: string; status: string } | undefined;
    return r
      ? { tenantId: r.tenant_id, botId, chatId, status: r.status as ConnectionRecord['status'] }
      : null;
  }

  async insertUpdate(args: {
    tenantId: string;
    botId: string;
    updateId: number;
    chatId: string;
    payloadHash: string;
    now?: number;
  }): Promise<{ row: StoredUpdate; duplicate: boolean }> {
    try {
      const rows = await this
        .sql`INSERT INTO telegram_updates (tenant_id, bot_id, update_id, chat_id, payload_hash)
        VALUES (${args.tenantId}, ${args.botId}, ${args.updateId}, ${args.chatId}, ${args.payloadHash}) RETURNING *`;
      return { row: toUpdate(rows[0]), duplicate: false };
    } catch (e) {
      if (e instanceof Error && 'code' in e && (e as { code: string }).code === '23505') {
        const rows = await this
          .sql`SELECT * FROM telegram_updates WHERE bot_id = ${args.botId} AND update_id = ${args.updateId} LIMIT 1`;
        return { row: toUpdate(rows[0]), duplicate: true };
      }
      throw e;
    }
  }

  async getUpdateScoped(tenantId: string, botId: string, updateId: number): Promise<StoredUpdate | null> {
    const rows = await this
      .sql`SELECT * FROM telegram_updates WHERE bot_id = ${botId} AND update_id = ${updateId} AND tenant_id = ${tenantId} LIMIT 1`;
    return rows[0] ? toUpdate(rows[0]) : null;
  }

  async createTask(args: {
    tenantId: string;
    updateRowId: string | null;
    taskType: string;
    idempotencyKey: string;
    now?: number;
  }): Promise<{ task: StoredTask; duplicate: boolean }> {
    try {
      const rows = await this.sql`INSERT INTO tasks (tenant_id, update_row_id, task_type, idempotency_key)
        VALUES (${args.tenantId}, ${args.updateRowId}, ${args.taskType}, ${args.idempotencyKey}) RETURNING *`;
      return { task: toTask(rows[0]), duplicate: false };
    } catch (e) {
      if (e instanceof Error && 'code' in e && (e as { code: string }).code === '23505') {
        const rows = await this
          .sql`SELECT * FROM tasks WHERE idempotency_key = ${args.idempotencyKey} LIMIT 1`;
        return { task: toTask(rows[0]), duplicate: true };
      }
      throw e;
    }
  }

  async getTask(id: string): Promise<StoredTask | null> {
    const rows = await this.sql`SELECT * FROM tasks WHERE id = ${id} LIMIT 1`;
    return rows[0] ? toTask(rows[0]) : null;
  }

  async getTaskScoped(tenantId: string, id: string): Promise<StoredTask | null> {
    const rows = await this.sql`SELECT * FROM tasks WHERE id = ${id} AND tenant_id = ${tenantId} LIMIT 1`;
    return rows[0] ? toTask(rows[0]) : null;
  }

  async transitionTask(id: string, to: TaskState, now?: number, errorCode?: string): Promise<StoredTask> {
    void now;
    const cur = await this.getTask(id);
    if (!cur) throw new Error('task_not_found');
    if (!canTransition(cur.state, to)) throw new Error(`illegal_transition:${cur.state}->${to}`);
    const rows = await this.sql`UPDATE tasks SET state = ${to}, error_code = ${errorCode ?? cur.errorCode},
      lease_owner = NULL, lease_expires_at = NULL, updated_at = now() WHERE id = ${id} AND state = ${cur.state} RETURNING *`;
    if (!rows[0]) throw new Error('task_state_changed');
    return toTask(rows[0]);
  }

  async claimTask(id: string, workerId: string, now?: number, leaseMs = 60000): Promise<StoredTask | null> {
    void now;
    const expires = new Date(Date.now() + leaseMs).toISOString();
    const rows = await this.sql`UPDATE tasks SET state = 'processing', lease_owner = ${workerId},
      lease_expires_at = ${expires}, updated_at = now()
      WHERE id = ${id} AND state = 'queued' RETURNING *`;
    return rows[0] ? toTask(rows[0]) : null;
  }

  async scheduleRetry(id: string, now?: number, errorCode = 'transient'): Promise<StoredTask> {
    void now;
    const rows = await this.sql`UPDATE tasks SET attempts = attempts + 1, error_code = ${errorCode},
      state = CASE WHEN attempts + 1 >= ${MAX_TASK_ATTEMPTS} THEN 'failed' ELSE 'retry_wait' END,
      next_attempt_at = CASE WHEN attempts + 1 >= ${MAX_TASK_ATTEMPTS} THEN NULL
        ELSE now() + (LEAST(POWER(2, LEAST(attempts + 1, 6))::int, 300) || ' seconds')::interval END,
      lease_owner = NULL, lease_expires_at = NULL, updated_at = now()
      WHERE id = ${id} RETURNING *`;
    if (!rows[0]) throw new Error('task_not_found');
    return toTask(rows[0]);
  }

  async sweep(now?: number): Promise<{ requeued: number; deadLettered: number; leaseReleased: number }> {
    void now;
    const rq = await this.sql`WITH m AS (UPDATE tasks SET state = 'queued', next_attempt_at = NULL,
      updated_at = now() WHERE state = 'retry_wait' AND next_attempt_at IS NOT NULL AND next_attempt_at <= now()
      RETURNING id) SELECT COUNT(*)::text AS n FROM m`;
    const ls = await this.sql`WITH m AS (UPDATE tasks SET state = 'queued', lease_owner = NULL,
      lease_expires_at = NULL, updated_at = now() WHERE state = 'processing' AND lease_expires_at IS NOT NULL
      AND lease_expires_at <= now() RETURNING id) SELECT COUNT(*)::text AS n FROM m`;
    return { requeued: Number(rq[0]?.n ?? 0), deadLettered: 0, leaseReleased: Number(ls[0]?.n ?? 0) };
  }

  async listByStateScoped(tenantId: string, state: TaskState): Promise<StoredTask[]> {
    const rows = await this
      .sql`SELECT * FROM tasks WHERE tenant_id = ${tenantId} AND state = ${state} ORDER BY created_at DESC LIMIT 100`;
    return rows.map(toTask);
  }

  async listByState(state: TaskState): Promise<StoredTask[]> {
    const rows = await this
      .sql`SELECT * FROM tasks WHERE state = ${state} ORDER BY created_at DESC LIMIT 100`;
    return rows.map(toTask);
  }

  async count(): Promise<{ updates: number; tasks: number }> {
    const u = await this.sql`SELECT COUNT(*)::text AS n FROM telegram_updates`;
    const t = await this.sql`SELECT COUNT(*)::text AS n FROM tasks`;
    return { updates: Number(u[0].n), tasks: Number(t[0].n) };
  }
}

export class PgPlaybooks {
  constructor(private sql: Sql) {}

  async create(args: {
    tenantId: string;
    title: string;
    content: string;
    category?: string;
    source?: string;
    officialFact?: OfficialFact;
    createdBy?: string | null;
    now?: number;
  }): Promise<PlaybookEntry> {
    if (!args.title.trim() || !args.content.trim()) throw new Error('invalid_entry:empty');
    if (args.content.length > 8000) throw new Error('invalid_entry:too_long');
    const officialFact =
      args.category === 'official' || args.officialFact ? validateOfficialFact(args.officialFact) : undefined;
    if (officialFact) assertOfficialAnswer(args.content, officialFact);
    const rows = await this
      .sql`INSERT INTO playbook_entries (tenant_id, title, content, source, category, official_fact, status, version, created_by)
      VALUES (${args.tenantId}, ${args.title.slice(0, 200)}, ${args.content}, ${officialFact?.sourceUrl ?? args.source ?? 'manager'}, ${officialFact ? 'official' : (args.category ?? 'general')}, ${officialFact ? JSON.stringify(officialFact) : null}::jsonb, 'draft', 1, ${args.createdBy ?? null})
      RETURNING *`;
    return toEntry(rows[0]);
  }

  async approve(tenantId: string, id: string, approver: string, now?: number): Promise<PlaybookEntry> {
    const cur = await this.get(tenantId, id);
    if (!cur) throw new Error('entry_not_found');
    if (cur.officialFact) {
      assertOfficialAnswer(cur.content, cur.officialFact);
      if ((now ?? Date.now()) >= cur.officialFact.expiresAt) throw new Error('official_fact_expired');
    }
    const rows = await this.sql`UPDATE playbook_entries SET status = 'approved', updated_at = now()
      WHERE id = ${id} AND tenant_id = ${tenantId} AND status <> 'archived' RETURNING *`;
    if (!rows[0]) throw new Error('entry_not_found');
    return toEntry(rows[0]);
  }

  async edit(
    tenantId: string,
    id: string,
    editor: string,
    patch: { title?: string; content?: string },
    now?: number
  ): Promise<PlaybookEntry> {
    void now;
    const cur = await this.get(tenantId, id);
    if (!cur) throw new Error('entry_not_found');
    if (cur.status === 'archived') throw new Error('entry_archived');
    if (cur.officialFact) throw new Error('official_fact_immutable');
    const title = (patch.title ?? cur.title).slice(0, 200);
    const content = (patch.content ?? cur.content).slice(0, 8000);
    if (!content.trim()) throw new Error('invalid_entry:empty');
    const rows = await this
      .sql`UPDATE playbook_entries SET title = ${title}, content = ${content}, version = version + 1,
      status = 'draft', updated_at = now() WHERE id = ${id} AND tenant_id = ${tenantId} RETURNING *`;
    return toEntry(rows[0]);
  }

  async get(tenantId: string, id: string): Promise<PlaybookEntry | null> {
    const rows = await this
      .sql`SELECT * FROM playbook_entries WHERE id = ${id} AND tenant_id = ${tenantId} LIMIT 1`;
    return rows[0] ? toEntry(rows[0]) : null;
  }

  async archive(tenantId: string, id: string, actor: string): Promise<PlaybookEntry> {
    void actor;
    const rows = await this.sql`UPDATE playbook_entries SET status = 'archived', updated_at = now()
      WHERE id = ${id} AND tenant_id = ${tenantId} RETURNING *`;
    if (!rows[0]) throw new Error('entry_not_found');
    return toEntry(rows[0]);
  }

  async allForTenant(tenantId: string): Promise<PlaybookEntry[]> {
    const rows = await this
      .sql`SELECT * FROM playbook_entries WHERE tenant_id = ${tenantId} AND (category = 'official' OR official_fact IS NOT NULL) ORDER BY updated_at DESC LIMIT 1001`;
    return rows.map(toEntry);
  }

  async approvedForTenant(tenantId: string): Promise<PlaybookEntry[]> {
    const rows = await this
      .sql`SELECT * FROM playbook_entries WHERE tenant_id = ${tenantId} AND status = 'approved'`;
    return rows.map(toEntry);
  }
}

export class PgApprovals {
  constructor(private sql: Sql) {}

  async create(args: {
    tenantId: string;
    taskId: string;
    action: string;
    proposedArgs: Record<string, unknown>;
    ttlMs?: number;
    now?: number;
  }): Promise<ApprovalRecord> {
    const expires = new Date(Date.now() + (args.ttlMs ?? 15 * 60 * 1000)).toISOString();
    const rows = await this
      .sql`INSERT INTO approvals (tenant_id, task_id, action, proposed_args, status, expires_at)
      VALUES (${args.tenantId}, ${args.taskId}, ${args.action}, ${JSON.stringify(args.proposedArgs)}, 'pending', ${expires})
      RETURNING *`;
    return toApproval(rows[0]);
  }

  async get(tenantId: string, id: string): Promise<ApprovalRecord | null> {
    const rows = await this.sql`SELECT * FROM approvals WHERE id = ${id} AND tenant_id = ${tenantId} LIMIT 1`;
    return rows[0] ? toApproval(rows[0]) : null;
  }

  async approve(
    tenantId: string,
    id: string,
    approver: string,
    role: string,
    now?: number
  ): Promise<ApprovalRecord> {
    const rec = await this.get(tenantId, id);
    if (!rec) throw new Error('approval_not_found');
    if (rec.status !== 'pending') throw new Error(`approval_not_pending:${rec.status}`);
    if (rec.expiresAt <= (now ?? Date.now())) {
      await this.sql`UPDATE approvals SET status = 'expired' WHERE id = ${id}`;
      throw new Error('approval_expired');
    }
    if (!canApprove(role as Role, rec.action)) throw new Error('approval_forbidden_role');
    const rows = await this
      .sql`UPDATE approvals SET status = 'approved', approved_by = ${approver}, approved_at = now()
      WHERE id = ${id} RETURNING *`;
    return toApproval(rows[0]);
  }

  async reject(
    tenantId: string,
    id: string,
    approver: string,
    role: string,
    now?: number
  ): Promise<ApprovalRecord> {
    void now;
    const rec = await this.get(tenantId, id);
    if (!rec) throw new Error('approval_not_found');
    if (rec.status !== 'pending') throw new Error(`approval_not_pending:${rec.status}`);
    if (!canApprove(role as Role, rec.action)) throw new Error('approval_forbidden_role');
    const rows = await this
      .sql`UPDATE approvals SET status = 'rejected', approved_by = ${approver}, approved_at = now()
      WHERE id = ${id} RETURNING *`;
    return toApproval(rows[0]);
  }

  async consumeForExecution(args: {
    tenantId: string;
    approvalId: string;
    taskId: string;
    action: string;
    actualArgs: Record<string, unknown>;
    now?: number;
  }): Promise<ApprovalRecord> {
    const now = args.now ?? Date.now();
    const rec = await this.get(args.tenantId, args.approvalId);
    if (!rec) throw new Error('approval_not_found');
    if (rec.status !== 'approved') throw new Error(`approval_not_approved:${rec.status}`);
    if (rec.expiresAt <= now) {
      await this.sql`UPDATE approvals SET status = 'expired' WHERE id = ${args.approvalId}`;
      throw new Error('approval_expired');
    }
    if (rec.taskId !== args.taskId) throw new Error('approval_wrong_task');
    if (rec.action !== args.action) throw new Error('approval_wrong_action');
    if (canonicalArgs(args.actualArgs) !== rec.proposedArgsHash) throw new Error('approval_args_mismatch');
    const rows = await this.sql`UPDATE approvals SET status = 'executed', approved_at = now()
      WHERE id = ${args.approvalId} AND tenant_id = ${args.tenantId} AND expires_at > now() AND status = 'approved' RETURNING *`;
    if (!rows[0]) throw new Error('approval_race_lost');
    return toApproval(rows[0]);
  }

  async invalidateApproved(tenantId: string, id: string): Promise<void> {
    await this
      .sql`UPDATE approvals SET status = 'rejected' WHERE tenant_id = ${tenantId} AND id = ${id} AND status = 'approved'`;
  }

  async pendingForTenant(tenantId: string): Promise<ApprovalRecord[]> {
    const rows = await this
      .sql`SELECT * FROM approvals WHERE tenant_id = ${tenantId} AND status = 'pending' ORDER BY created_at DESC LIMIT 100`;
    return rows.map(toApproval);
  }

  async pendingApproved(): Promise<ApprovalRecord[]> {
    const rows = await this
      .sql`SELECT * FROM approvals WHERE status = 'approved' AND expires_at > now() ORDER BY created_at ASC LIMIT 50`;
    return rows.map(toApproval);
  }
}

export class PgAudit {
  constructor(private sql: Sql) {}
  async record(e: {
    tenantId: string;
    actorType: 'agent' | 'manager' | 'system';
    actorId: string;
    action: string;
    policyVersion: string;
    approvalId?: string;
    outcome: string;
    sourceUpdateId?: number;
    createdAt?: number;
  }): Promise<AuditEntry> {
    const details = e.approvalId ? JSON.stringify({ approvalId: e.approvalId }) : '{}';
    const rows = await this
      .sql`INSERT INTO action_log (tenant_id, actor_type, actor_id, action, policy_version, outcome, source_update_id, details)
      VALUES (${e.tenantId}, ${e.actorType}, ${e.actorId}, ${e.action}, ${e.policyVersion}, ${e.outcome}, ${e.sourceUpdateId ?? null}, ${details})
      RETURNING id, created_at`;
    return {
      id: String((rows[0] as { id: string }).id),
      tenantId: e.tenantId,
      actorType: e.actorType,
      actorId: e.actorId,
      action: e.action,
      policyVersion: e.policyVersion,
      approvalId: e.approvalId,
      outcome: e.outcome as AuditEntry['outcome'],
      sourceUpdateId: e.sourceUpdateId,
      createdAt: ms((rows[0] as { created_at: unknown }).created_at),
    };
  }
  async forTenant(tenantId: string): Promise<AuditEntry[]> {
    const rows = await this
      .sql`SELECT * FROM action_log WHERE tenant_id = ${tenantId} ORDER BY created_at DESC LIMIT 100`;
    return rows.map((r) => {
      const details = (r.details ?? {}) as { approvalId?: string };
      return {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        actorType: String(r.actor_type),
        actorId: String(r.actor_id),
        action: String(r.action),
        policyVersion: String(r.policy_version),
        approvalId: details.approvalId,
        outcome: String(r.outcome),
        sourceUpdateId: r.source_update_id === null ? undefined : num(r.source_update_id),
        createdAt: ms(r.created_at),
      } as AuditEntry;
    });
  }
}

export class PgUsage {
  constructor(private sql: Sql) {}
  async record(e: {
    tenantId: string;
    taskId: string;
    provider: string;
    model: string;
    callType: string;
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number;
    latencyMs?: number;
    createdAt?: number;
  }): Promise<UsageRecord> {
    const rows = await this
      .sql`INSERT INTO usage_ledger (tenant_id, task_id, provider, model, input_tokens, output_tokens, estimated_cost_usd)
      VALUES (${e.tenantId}, ${e.taskId}, ${e.provider}, ${e.model}, ${e.inputTokens}, ${e.outputTokens}, ${e.estimatedCostUsd})
      RETURNING id, created_at`;
    return {
      id: String((rows[0] as { id: string }).id),
      tenantId: e.tenantId,
      taskId: e.taskId,
      provider: e.provider,
      model: e.model,
      callType: e.callType as UsageRecord['callType'],
      inputTokens: e.inputTokens,
      outputTokens: e.outputTokens,
      estimatedCostUsd: e.estimatedCostUsd,
      latencyMs: e.latencyMs ?? 0,
      createdAt: ms((rows[0] as { created_at: unknown }).created_at),
    };
  }
  async forTenant(tenantId: string): Promise<UsageRecord[]> {
    const rows = await this
      .sql`SELECT * FROM usage_ledger WHERE tenant_id = ${tenantId} ORDER BY created_at DESC LIMIT 100`;
    return rows.map(
      (r) =>
        ({
          id: String(r.id),
          tenantId: String(r.tenant_id),
          taskId: String(r.task_id),
          provider: String(r.provider),
          model: String(r.model),
          callType: String(r.call_type),
          inputTokens: num(r.input_tokens),
          outputTokens: num(r.output_tokens),
          estimatedCostUsd: Number(r.estimated_cost_usd),
          latencyMs: 0,
          createdAt: ms(r.created_at),
        }) as UsageRecord
    );
  }
  async totalCostFor(tenantId: string): Promise<number> {
    const rows = await this
      .sql`SELECT COALESCE(SUM(estimated_cost_usd), 0)::text AS s FROM usage_ledger WHERE tenant_id = ${tenantId}`;
    return Number(rows[0].s);
  }
}

export class PgAssuranceControls {
  constructor(
    private sql: Sql,
    private globalHoldFlag: boolean
  ) {}
  async paused(tenantId: string): Promise<boolean> {
    const rows = await this.sql`SELECT assurance_paused FROM tenants WHERE id = ${tenantId}`;
    return rows[0]?.assurance_paused !== false;
  }
  async setPaused(tenantId: string, paused: boolean): Promise<void> {
    const rows = await this
      .sql`UPDATE tenants SET assurance_paused = ${paused} WHERE id = ${tenantId} RETURNING id`;
    if (!rows[0]) throw new Error('tenant_not_found');
  }
  globalHold(): boolean {
    return this.globalHoldFlag;
  }
}
