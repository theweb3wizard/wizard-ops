import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { createApi, type ApiDeps } from '../apps/worker/src/api.js';
import { InMemoryStore } from '../packages/db/src/store.js';
import { PlaybookStore } from '../packages/knowledge/src/playbook.js';
import { ApprovalStore } from '../packages/policy/src/approvals.js';
import { AuditLog } from '../packages/observability/src/audit.js';
import { UsageLedger } from '../packages/observability/src/usage.js';
import { SwitchState } from '../packages/policy/src/switches.js';
import { MembershipStore } from '../packages/policy/src/memberships.js';

const ENV = { APP_ENV: 'development', MOCK_AI: 'true' };

function setup() {
  const deps: ApiDeps = {
    store: new InMemoryStore(),
    playbooks: new PlaybookStore(),
    approvals: new ApprovalStore(),
    audit: new AuditLog(),
    usage: new UsageLedger(),
    switches: new SwitchState(),
    members: new MembershipStore(),
  };
  const app = new Hono();
  app.route('/api', createApi(deps));
  return { app, deps };
}

const OWNER = 'Bearer dev-t1-owner-alice';
const VIEWER = 'Bearer dev-t1-viewer-bob';
const OTHER = 'Bearer dev-t2-owner-carol';

function setupSetup() {
  return setup();
}
void setupSetup;

async function get(app: Hono, path: string, token?: string, env: Record<string, string> = ENV) {
  return app.request(path, { headers: token ? { Authorization: token } : {} }, env);
}

async function post(
  app: Hono,
  path: string,
  body: unknown,
  token?: string,
  env: Record<string, string> = ENV
) {
  return app.request(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
      body: JSON.stringify(body),
    },
    env
  );
}

describe('phase 7 operations api', () => {
  it('unauthorized without token; dev stub fails closed outside development', async () => {
    const { app } = setup();
    expect((await get(app, '/api/status')).status).toBe(401);
    expect((await get(app, '/api/status', OWNER)).status).toBe(200);
    expect((await get(app, '/api/status', OWNER, { APP_ENV: 'production', MOCK_AI: 'true' })).status).toBe(
      503
    );
  });

  it('tenant isolation: t2 cannot see or approve t1 items', async () => {
    const { app, deps } = setup();
    const created = await post(app, '/api/knowledge', { title: 'Fees', content: 'Fees are 2%.' }, OWNER);
    expect(created.status).toBe(201);
    const entry = (await created.json()) as { entry: { id: string } };
    const okAppr = await post(app, `/api/knowledge/${entry.entry.id}/approve`, {}, OWNER);
    expect(okAppr.status).toBe(200);

    const appr = await deps.approvals.create({
      tenantId: 't1',
      taskId: 'task-1',
      action: 'ban_member',
      proposedArgs: { user: 'u' },
    });
    const cross = await post(app, `/api/approvals/${appr.id}/approve`, { confirm: true }, OTHER);
    expect(cross.status).toBe(404);

    const list = (await (await get(app, '/api/knowledge', OTHER)).json()) as { entries: unknown[] };
    expect(list.entries).toEqual([]);
  });

  it('approval requires explicit confirmation; viewer cannot approve or pause', async () => {
    const { app, deps } = setup();
    const appr = await deps.approvals.create({
      tenantId: 't1',
      taskId: 'task-1',
      action: 'delete_message',
      proposedArgs: { id: 'm1' },
    });
    const preview = await post(app, `/api/approvals/${appr.id}/approve`, {}, OWNER);
    const pj = (await preview.json()) as { requiresConfirmation?: boolean; action?: string };
    expect(pj.requiresConfirmation).toBe(true);
    expect(pj.action).toBe('delete_message');

    expect((await post(app, `/api/approvals/${appr.id}/approve`, { confirm: true }, VIEWER)).status).toBe(
      403
    );
    expect((await post(app, '/api/pause', {}, VIEWER)).status).toBe(403);
    expect((await post(app, `/api/approvals/${appr.id}/approve`, { confirm: true }, OWNER)).status).toBe(200);
  });

  it('pause/resume + status reflect backend truth; audit scoped', async () => {
    const { app, deps } = setup();
    await post(app, '/api/pause', {}, OWNER);
    const st = (await (await get(app, '/api/status', OWNER)).json()) as { paused: boolean };
    expect(st.paused).toBe(true);
    deps.audit.record({
      tenantId: 't1',
      actorType: 'manager',
      actorId: 'alice',
      action: 'x',
      policyVersion: 'v',
      outcome: 'confirmed',
    });
    deps.audit.record({
      tenantId: 't2',
      actorType: 'manager',
      actorId: 'carol',
      action: 'x',
      policyVersion: 'v',
      outcome: 'confirmed',
    });
    const au = (await (await get(app, '/api/audit', OWNER)).json()) as { entries: { tenantId: string }[] };
    expect(au.entries.every((e) => e.tenantId === 't1')).toBe(true);
    expect((await get(app, '/api/audit', VIEWER)).status).toBe(403);
  });
});
