import { Hono } from 'hono';
import { loadConfig } from '../../../packages/config/src/config.js';
import type { MembershipStore } from '../../../packages/policy/src/memberships.js';
import { canApprove, type Role } from '../../../packages/policy/src/roles.js';
import type {
  TaskStorePort,
  PlaybookPort,
  ApprovalPort,
  AuditPort,
  UsagePort,
} from '../../../packages/db/src/ports.js';
import type { SwitchState } from '../../../packages/policy/src/switches.js';
import { DevStubSessions, type Session } from '../../../packages/auth/src/sessions.js';
import type { TaskState } from '../../../packages/domain/src/types.js';

export interface ApiDeps {
  store: TaskStorePort;
  playbooks: PlaybookPort;
  approvals: ApprovalPort;
  audit: AuditPort;
  usage: UsagePort;
  switches: SwitchState;
  members: MembershipStore;
}

type Ctx = { Variables: { session: Session } };

function forbidden(
  c: { json: (o: unknown, s?: number) => Response },
  session: Session,
  roles: Role[]
): Response | null {
  if (!roles.includes(session.role)) return c.json({ ok: false, error: 'forbidden' }, 403);
  return null;
}

export function createApi(deps: ApiDeps) {
  const api = new Hono<Ctx>();

  api.use('*', async (c, next) => {
    const env = c.env as Record<string, string | undefined>;
    let cfg;
    try {
      cfg = loadConfig({ APP_ENV: env.APP_ENV, MOCK_AI: env.MOCK_AI });
    } catch {
      return c.json({ ok: false, error: 'misconfigured' }, 503);
    }
    const provider = new DevStubSessions(cfg.APP_ENV);
    const header = c.req.header('Authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7) : null;
    const session = await provider.verify(token);
    if (!session) return c.json({ ok: false, error: 'unauthorized' }, 401);
    const stored = deps.members.roleOf(session.tenantId, session.userId);
    if (stored && stored !== session.role) {
      return c.json({ ok: false, error: 'forbidden_role_mismatch' }, 403);
    }
    if (!stored) deps.members.set(session.tenantId, session.userId, session.role);
    c.set('session', session);
    await next();
  });

  api.get('/status', async (c) => {
    const s = c.get('session');
    const pending = await deps.approvals.pendingForTenant(s.tenantId);
    return c.json({
      ok: true,
      tenantId: s.tenantId,
      role: s.role,
      paused: deps.switches.isPaused(s.tenantId),
      globalKilled: deps.switches.isGlobalKilled(),
      pendingApprovals: pending.length,
      usageUsd: await deps.usage.totalCostFor(s.tenantId),
    });
  });

  api.get('/tasks', async (c) => {
    const s = c.get('session');
    const state = c.req.query('state');
    const states: TaskState[] = [
      'received',
      'queued',
      'processing',
      'needs_approval',
      'retry_wait',
      'completed',
      'ignored',
      'rejected',
      'failed',
    ];
    const all: Array<{
      id: string;
      state: string;
      attempts: number;
      errorCode: string | null;
      createdAt: number;
    }> = [];
    for (const st of states) {
      for (const t of await deps.store.listByState(st)) {
        if (t.tenantId !== s.tenantId) continue;
        if (state && t.state !== state) continue;
        all.push({
          id: t.id,
          state: t.state,
          attempts: t.attempts,
          errorCode: t.errorCode,
          createdAt: t.createdAt,
        });
      }
    }
    return c.json({ ok: true, tasks: all.slice(0, 100) });
  });

  api.get('/approvals', async (c) => {
    const s = c.get('session');
    return c.json({ ok: true, approvals: await deps.approvals.pendingForTenant(s.tenantId) });
  });

  api.post('/approvals/:id/approve', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin', 'operator', 'moderator']);
    if (f) return f;
    const id = c.req.param('id');
    const rec = await deps.approvals.get(s.tenantId, id);
    if (!rec) return c.json({ ok: false, error: 'not_found' }, 404);
    if (!canApprove(s.role, rec.action)) return c.json({ ok: false, error: 'forbidden' }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { confirm?: boolean };
    if (body.confirm !== true) {
      return c.json({
        ok: true,
        requiresConfirmation: true,
        action: rec.action,
        proposedArgs: rec.proposedArgs,
        expiresAt: rec.expiresAt,
      });
    }
    try {
      return c.json({ ok: true, approval: await deps.approvals.approve(s.tenantId, id, s.userId, s.role) });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : 'failed' }, 409);
    }
  });

  api.post('/approvals/:id/reject', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin', 'operator', 'moderator']);
    if (f) return f;
    try {
      return c.json({
        ok: true,
        approval: await deps.approvals.reject(s.tenantId, c.req.param('id'), s.userId, s.role),
      });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : 'failed' }, 409);
    }
  });

  api.get('/knowledge', async (c) => {
    const s = c.get('session');
    return c.json({ ok: true, entries: await deps.playbooks.approvedForTenant(s.tenantId) });
  });

  api.post('/knowledge', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin', 'operator']);
    if (f) return f;
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      content?: string;
      category?: string;
    };
    try {
      const e = await deps.playbooks.create({
        tenantId: s.tenantId,
        title: body.title ?? '',
        content: body.content ?? '',
        category: body.category,
        createdBy: s.userId,
      });
      return c.json({ ok: true, entry: e }, 201);
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : 'invalid' }, 400);
    }
  });

  api.post('/knowledge/:id/approve', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    try {
      return c.json({
        ok: true,
        entry: await deps.playbooks.approve(s.tenantId, c.req.param('id'), s.userId),
      });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : 'failed' }, 409);
    }
  });

  api.post('/pause', (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    deps.switches.pauseTenant(s.tenantId, s.userId);
    return c.json({ ok: true, paused: true });
  });

  api.post('/resume', (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    deps.switches.resumeTenant(s.tenantId, s.userId);
    return c.json({ ok: true, paused: false });
  });

  api.get('/usage', async (c) => {
    const s = c.get('session');
    const rows = await deps.usage.forTenant(s.tenantId);
    return c.json({
      ok: true,
      totalUsd: await deps.usage.totalCostFor(s.tenantId),
      calls: rows.length,
      rows: rows.slice(-100),
    });
  });

  api.get('/audit', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin', 'operator']);
    if (f) return f;
    return c.json({ ok: true, entries: (await deps.audit.forTenant(s.tenantId)).slice(-100) });
  });

  return api;
}
