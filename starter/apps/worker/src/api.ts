import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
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
import { AccessSessions } from '../../../packages/auth/src/access.js';
import { DevStubSessions, type Session } from '../../../packages/auth/src/sessions.js';
import {
  assuranceSummary,
  resolveOfficialAnswer,
  validateOfficialFact,
  revalidateOfficialAnswer,
} from '../../../packages/knowledge/src/assurance.js';
import { POLICY_VERSION } from '../../../packages/policy/src/registry.js';
import type { TaskState } from '../../../packages/domain/src/types.js';

export interface ApiDeps {
  store: TaskStorePort;
  playbooks: PlaybookPort;
  approvals: ApprovalPort;
  audit: AuditPort;
  usage: UsagePort;
  switches: SwitchState;
  members: MembershipStore;
  persistentControls?: {
    paused(tenantId: string): Promise<boolean>;
    setPaused(tenantId: string, paused: boolean): Promise<void>;
    globalHold(): boolean;
  };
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

  api.use('*', bodyLimit({ maxSize: 32 * 1024 }));
  api.use('*', async (c, next) => {
    const env = c.env as Record<string, string | undefined>;
    const appEnv = env.APP_ENV ?? 'development';
    let session: Session | null;
    if (appEnv === 'development') {
      // A dev assertion is permitted only for local mock environments.
      if (env.MOCK_AI === 'false' || env.DATABASE_URL)
        return c.json({ ok: false, error: 'misconfigured' }, 503);
      const provider = new DevStubSessions(appEnv);
      const header = c.req.header('Authorization');
      session = await provider.verify(header?.startsWith('Bearer ') ? header.slice(7) : null);
      if (session) {
        const stored = deps.members.roleOf(session.tenantId, session.userId);
        if (stored && stored !== session.role)
          return c.json({ ok: false, error: 'forbidden_role_mismatch' }, 403);
        if (!stored) deps.members.set(session.tenantId, session.userId, session.role);
      }
    } else {
      if (
        !['production', 'staging'].includes(appEnv) ||
        !deps.persistentControls ||
        !env.ACCESS_ISSUER ||
        !env.ACCESS_AUDIENCE ||
        !env.ACCESS_SUBJECT_BINDINGS
      )
        return c.json({ ok: false, error: 'misconfigured' }, 503);
      let provider;
      try {
        provider = new AccessSessions(env.ACCESS_ISSUER, env.ACCESS_AUDIENCE, env.ACCESS_SUBJECT_BINDINGS);
      } catch {
        return c.json({ ok: false, error: 'misconfigured' }, 503);
      }
      session = await provider.verify(c.req.header('Cf-Access-Jwt-Assertion') ?? null);
      // Prevent cross-origin state changes when authentication is browser mediated.
      if (session && c.req.method !== 'GET' && c.req.method !== 'HEAD') {
        const source = c.req.header('Origin');
        const expected = env.CONSOLE_ORIGIN;
        if (!expected || !source || source !== expected)
          return c.json({ ok: false, error: 'forbidden_origin' }, 403);
      }
    }
    if (!session) return c.json({ ok: false, error: 'unauthorized' }, 401);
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
      userId: s.userId,
      paused: deps.persistentControls
        ? await deps.persistentControls.paused(s.tenantId)
        : deps.switches.isPaused(s.tenantId),
      globalKilled: deps.persistentControls
        ? deps.persistentControls.globalHold()
        : deps.switches.isGlobalKilled(),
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
      for (const t of await deps.store.listByStateScoped(s.tenantId, st)) {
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
    if (
      deps.persistentControls &&
      (rec.action !== 'reply_approved_faq' || rec.proposedArgs.evidence === undefined)
    )
      return c.json({ ok: false, error: 'official_answer_required' }, 409);
    if (
      rec.proposedArgs.evidence !== undefined &&
      !revalidateOfficialAnswer(
        { text: rec.proposedArgs.text, evidence: rec.proposedArgs.evidence },
        await deps.playbooks.allForTenant(s.tenantId),
        s.tenantId
      )
    ) {
      return c.json({ ok: false, error: 'official_answer_stale_or_conflicting' }, 409);
    }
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

  api.get('/assurance', async (c) => {
    const s = c.get('session');
    const entries = await deps.playbooks.allForTenant(s.tenantId);
    return c.json({
      ok: true,
      entries: entries.filter((e) => e.category === 'official' || e.officialFact),
      ...assuranceSummary(entries, s.tenantId),
    });
  });

  api.post('/assurance/preview', async (c) => {
    const s = c.get('session');
    const body = (await c.req.json().catch(() => ({}))) as { question?: unknown };
    if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 4000)
      return c.json({ ok: false, error: 'invalid_question' }, 400);
    const result = resolveOfficialAnswer(
      body.question,
      await deps.playbooks.allForTenant(s.tenantId),
      s.tenantId
    );
    return c.json({ ok: true, result });
  });

  api.post('/knowledge/:id/archive', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    try {
      const e = await deps.playbooks.archive(s.tenantId, c.req.param('id'), s.userId);
      await deps.audit.record({
        tenantId: s.tenantId,
        actorType: 'manager',
        actorId: s.userId,
        action: 'archive_knowledge',
        policyVersion: POLICY_VERSION,
        outcome: 'confirmed',
      });
      return c.json({ ok: true, entry: e });
    } catch {
      return c.json({ ok: false, error: 'entry_not_found' }, 404);
    }
  });

  api.post('/knowledge', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin', 'operator']);
    if (f) return f;
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      content?: string;
      category?: string;
      officialFact?: unknown;
    };
    try {
      const e = await deps.playbooks.create({
        tenantId: s.tenantId,
        title: body.title ?? '',
        content: body.content ?? '',
        category: body.category,
        ...(body.category === 'official' || body.officialFact !== undefined
          ? { officialFact: validateOfficialFact(body.officialFact) }
          : {}),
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
      const entry = await deps.playbooks.approve(s.tenantId, c.req.param('id'), s.userId);
      await deps.audit.record({
        tenantId: s.tenantId,
        actorType: 'manager',
        actorId: s.userId,
        action: 'approve_knowledge',
        policyVersion: POLICY_VERSION,
        outcome: 'confirmed',
      });
      return c.json({ ok: true, entry });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : 'failed' }, 409);
    }
  });

  api.post('/pause', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    if (deps.persistentControls) await deps.persistentControls.setPaused(s.tenantId, true);
    else deps.switches.pauseTenant(s.tenantId, s.userId);
    return c.json({ ok: true, paused: true });
  });

  api.post('/resume', async (c) => {
    const s = c.get('session');
    const f = forbidden(c, s, ['owner', 'admin']);
    if (f) return f;
    if (deps.persistentControls) await deps.persistentControls.setPaused(s.tenantId, false);
    else deps.switches.resumeTenant(s.tenantId, s.userId);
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
