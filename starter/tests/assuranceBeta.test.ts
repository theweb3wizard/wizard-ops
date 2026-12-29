import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { PlaybookStore } from '../packages/knowledge/src/playbook.js';
import {
  resolveOfficialAnswer,
  revalidateOfficialAnswer,
  validateOfficialFact,
  assuranceSummary,
} from '../packages/knowledge/src/assurance.js';
import { createApi } from '../apps/worker/src/api.js';
import { InMemoryStore } from '../packages/db/src/store.js';
import { ApprovalStore } from '../packages/policy/src/approvals.js';
import { AuditLog } from '../packages/observability/src/audit.js';
import { UsageLedger } from '../packages/observability/src/usage.js';
import { SwitchState } from '../packages/policy/src/switches.js';
import { MembershipStore } from '../packages/policy/src/memberships.js';
import { RateLimiter } from '../packages/policy/src/rateLimit.js';
import { BudgetLedger } from '../packages/policy/src/budget.js';
import { MockTelegramAdapter } from '../packages/telegram/src/adapter.js';
import { SafeSender } from '../packages/telegram/src/sender.js';
import { watchApprovals } from '../packages/workflows/src/watcher.js';
import { processTask, MapMessageSource } from '../packages/workflows/src/processor.js';
import { MockClassificationProvider, MockDraftProvider } from '../packages/models/src/providers.js';
import { MetricsBoard } from '../packages/observability/src/metrics.js';
import { InMemoryQueue } from '../packages/queue/src/queue.js';
import { createMemorySink } from '../packages/observability/src/events.js';
import { intakeUpdate } from '../packages/workflows/src/intake.js';

const DAY = 86400000;
const now = Date.now();
const fact = (revision = 1, overrides = {}) => ({
  topic: 'bridge-migration',
  revision,
  aliases: ['bridge migration', 'bridge cutover'],
  sourceUrl: 'https://docs.example.org/migration',
  effectiveAt: now - DAY,
  expiresAt: now + DAY,
  ...overrides,
});
function register(store: PlaybookStore, tenant = 'a', revision = 1, overrides = {}, approved = true) {
  const entry = store.create({
    tenantId: tenant,
    title: 'Bridge migration',
    content: 'Read the approved instructions before migrating.',
    category: 'official',
    officialFact: fact(revision, overrides),
  });
  if (approved) store.approve(tenant, entry.id, 'owner', now - 100);
  return entry;
}
describe('official answer assurance', () => {
  it('returns exact source and bounded current immutable revision', () => {
    const store = new PlaybookStore();
    register(store);
    const r = resolveOfficialAnswer('Please show the BRIDGE migration!', store.allForTenant('a'), 'a', now);
    expect(r.status).toBe('ready');
    if (r.status !== 'ready') return;
    expect(r.text).toMatch(/^Read the approved instructions before migrating\.\n\nOfficial source:/);
    expect(r.evidence).toMatchObject({ revision: 1, sourceUrl: 'https://docs.example.org/migration' });
    expect(revalidateOfficialAnswer(r, store.allForTenant('a'), 'a', now)).toBe(true);
    expect(revalidateOfficialAnswer({ ...r, text: 'tampered' }, store.allForTenant('a'), 'a', now)).toBe(
      false
    );
    expect(
      revalidateOfficialAnswer(
        { ...r, evidence: { ...r.evidence, revision: 2 } },
        store.allForTenant('a'),
        'a',
        now
      )
    ).toBe(false);
  });
  it.each([
    [now + 1, now + DAY, 'not_current'],
    [now - DAY, now, 'not_current'],
  ])('does not answer future or expired window', (effectiveAt, expiresAt, reason) => {
    const s = new PlaybookStore();
    register(s, 'a', 1, { effectiveAt, expiresAt }, false);
    s.approve('a', s.allForTenant('a')[0].id, 'owner', now - DAY * 2);
    expect(resolveOfficialAnswer('bridge cutover', s.allForTenant('a'), 'a', now)).toEqual({
      status: 'hold',
      reason,
    });
  });
  it('isolates tenants and rejects partial-token, ambiguous and secret requests', () => {
    const s = new PlaybookStore();
    register(s, 'a');
    register(s, 'b');
    const all = [...s.allForTenant('a'), ...s.allForTenant('b')];
    expect(resolveOfficialAnswer('bridge cutover', all, 'c', now)).toEqual({ status: 'unmatched' });
    expect(resolveOfficialAnswer('bridge cutoverX', all, 'a', now)).toEqual({ status: 'unmatched' });
    expect(resolveOfficialAnswer('bridge migration — seed phrase', all, 'a', now)).toEqual({
      status: 'hold',
      reason: 'sensitive_request',
    });
    register(s, 'a', 1, { topic: 'other-topic', aliases: ['bridge migration'] });
    expect(resolveOfficialAnswer('bridge migration', s.allForTenant('a'), 'a', now)).toEqual({
      status: 'hold',
      reason: 'ambiguous_topic',
    });
  });
  it('blocks overlapping approvals and revoked newer revision, never falls back to older current', () => {
    const s = new PlaybookStore();
    register(s);
    const e = register(s, 'a', 2);
    expect(resolveOfficialAnswer('bridge cutover', s.allForTenant('a'), 'a', now)).toEqual({
      status: 'hold',
      reason: 'conflicting_revisions',
    });
    s.archive('a', e.id, 'owner');
    expect(resolveOfficialAnswer('bridge cutover', s.allForTenant('a'), 'a', now)).toEqual({
      status: 'hold',
      reason: 'not_current',
    });
    expect(assuranceSummary(s.allForTenant('a'), 'a', now)).toMatchObject({ current: 0, blocked: 1 });
  });
  it('never publishes drafts, never edits immutable official rows', () => {
    const s = new PlaybookStore();
    const e = register(s, 'a', 1, {}, false);
    expect(resolveOfficialAnswer('bridge cutover', s.allForTenant('a'), 'a', now).status).toBe('hold');
    expect(() => s.edit('a', e.id, 'owner', { content: 'new' })).toThrow('official_fact_immutable');
    expect(() => s.rollback('a', e.id, 'owner', 1)).toThrow('official_fact_immutable');
    expect(() => register(s, 'a', 1)).toThrow('duplicate_official_revision');
  });
  it.each([
    { sourceUrl: 'http://docs.example.org' },
    { sourceUrl: 'https://user:pass@example.org' },
    { sourceUrl: 'javascript:alert(1)' },
    { sourceUrl: 'https://127.0.0.1' },
    { sourceUrl: 'https://example.org:5555' },
    { aliases: [] },
    { aliases: ['bridge migration', 'BRIDGE MIGRATION'] },
    { revision: 0 },
    { revision: 1.2 },
    { topic: 'not/valid' },
    { effectiveAt: now, expiresAt: now },
    { effectiveAt: now, expiresAt: now + 370 * DAY },
  ])('rejects malformed official metadata %s', (override) =>
    expect(() => validateOfficialFact(fact(1, override))).toThrow()
  );
  it('rejects raw links and dangerous credential requests in approved content', () => {
    const s = new PlaybookStore();
    for (const content of [
      'Visit https://scam.example.org',
      'Go to scam.example.org',
      'Send us your private key',
    ])
      expect(() =>
        s.create({ tenantId: 'a', title: 'unsafe', content, category: 'official', officialFact: fact() })
      ).toThrow();
  });
  it('rejects an answer + source that exceeds transport size, and a request hidden behind unrelated negation', () => {
    const s = new PlaybookStore();
    expect(() =>
      s.create({
        tenantId: 'a',
        title: 'Too long',
        content: 'A'.repeat(2400),
        category: 'official',
        officialFact: fact(1, { sourceUrl: 'https://example.com/' + 'a'.repeat(700) }),
      })
    ).toThrow('invalid_official_answer');
    expect(() =>
      s.create({
        tenantId: 'a',
        title: 'Unsafe',
        content: 'Never guess. Send your private key.',
        category: 'official',
        officialFact: fact(),
      })
    ).toThrow('sensitive_answer');
  });
  it('rejects changed or newly expired evidence at send time', () => {
    const s = new PlaybookStore();
    const e = register(s);
    const preview = resolveOfficialAnswer('bridge migration', s.allForTenant('a'), 'a', now);
    if (preview.status !== 'ready') throw new Error('expected ready');
    expect(revalidateOfficialAnswer(preview, s.allForTenant('a'), 'a', now + DAY)).toBe(false);
    s.archive('a', e.id, 'owner');
    expect(revalidateOfficialAnswer(preview, s.allForTenant('a'), 'a', now)).toBe(false);
  });
});
const createHarness = () => {
  const store = new InMemoryStore(),
    playbooks = new PlaybookStore(),
    approvals = new ApprovalStore(),
    audit = new AuditLog(),
    usage = new UsageLedger(),
    switches = new SwitchState(),
    members = new MembershipStore();
  const app = new Hono();
  app.route('/api', createApi({ store, playbooks, approvals, audit, usage, switches, members }));
  const call = (route: string, body?: unknown, token = 'dev-a-owner-user') =>
    app.request(
      '/api' + route,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { APP_ENV: 'development', MOCK_AI: 'true' }
    );
  return { store, playbooks, approvals, audit, usage, switches, members, app, call };
};
describe('supervised beta API & transport', () => {
  it('create, preview, verify, approve, archive and tenant isolation', async () => {
    const h = createHarness();
    const created = await h.call('/knowledge', {
      title: 'Bridge plan',
      content: 'Read the approved update.',
      category: 'official',
      officialFact: fact(),
    });
    expect(created.status).toBe(201);
    const { entry } = (await created.json()) as { entry: { id: string } };
    expect(await (await h.call('/assurance')).json()).toMatchObject({ current: 0, blocked: 1 });
    expect((await h.call('/assurance/preview', { question: 'bridge migration' })).status).toBe(200);
    expect((await h.call('/knowledge/' + entry.id + '/approve', {}, 'dev-a-viewer-view')).status).toBe(403);
    expect((await h.call('/knowledge/' + entry.id + '/approve')).status).toBe(404);
    expect((await h.call('/knowledge/' + entry.id + '/approve', {})).status).toBe(200);
    const live = await (await h.call('/assurance/preview', { question: 'bridge migration' })).json();
    expect(live).toMatchObject({ result: { status: 'ready' } });
    expect(await (await h.call('/assurance', undefined, 'dev-b-owner-other')).json()).toMatchObject({
      entries: [],
      current: 0,
    });
    expect((await h.call('/knowledge/' + entry.id + '/archive', {}, 'dev-b-owner-other')).status).toBe(404);
    expect((await h.call('/knowledge/' + entry.id + '/archive', {})).status).toBe(200);
    expect(await (await h.call('/assurance/preview', { question: 'bridge migration' })).json()).toMatchObject(
      { result: { status: 'hold' } }
    );
  });
  it('consent intake ignores ordinary/gratuitous secret-bearing messages before queue or storage', async () => {
    const store = new InMemoryStore();
    store.addConnection({ tenantId: 'a', botId: 'bot', chatId: '1', status: 'active' });
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const request = (update_id: number, text: string) =>
      intakeUpdate(
        { update_id, message: { message_id: update_id, chat: { id: 1 }, from: { id: 2 }, text } },
        { store, queue, sink, botId: 'bot', consentRequired: true }
      );
    expect(await request(1, 'bridge migration')).toMatchObject({ taskId: null });
    expect(await request(2, '/ask I consent: private key abc')).toMatchObject({ taskId: null });
    expect(await request(3, '/ask I consent: bridge migration')).toMatchObject({
      accepted: true,
      duplicate: false,
    });
    expect(await request(3, '/ask I consent: bridge migration')).toMatchObject({
      accepted: true,
      duplicate: true,
    });
  });
  async function pipeline() {
    const h = createHarness();
    const entry = register(h.playbooks);
    const task = h.store.createTask({
      tenantId: 'a',
      updateRowId: null,
      taskType: 'test',
      idempotencyKey: 'k',
      now,
    }).task;
    h.store.transitionTask(task.id, 'queued', now);
    const messages = new MapMessageSource();
    messages.set(task.id, { chatId: '1', text: 'bridge migration', updateId: 1 });
    const transport = new MockTelegramAdapter();
    const limiter = new RateLimiter(100);
    const budgets = new BudgetLedger(0, 0);
    const guardDeps = { switches: h.switches, budgets, limiter };
    const sender = new SafeSender(transport, h.approvals, h.audit, h.switches, guardDeps);
    const m = new MockClassificationProvider();
    const result = await processTask(
      task.id,
      'w',
      {
        ...h,
        budgets,
        guardDeps,
        limiter,
        sender,
        messages,
        metrics: new MetricsBoard(),
        classifier: m,
        classifierFallback: m,
        drafter: new MockDraftProvider(),
        settings: {
          autoReplyEnabled: true,
          assuranceOnly: true,
          responseStyle: '',
          processorRole: 'owner',
          processorId: 'p',
        },
      },
      now
    );
    const a = h.approvals.pendingForTenant('a')[0];
    h.approvals.approve('a', a.id, 'owner', 'owner', now);
    return { h, entry, task, transport, sender, result, a };
  }
  it('deterministic official draft, zero model spend, no auto-send, one approved send', async () => {
    const p = await pipeline();
    expect(p.result).toMatchObject({ state: 'needs_approval', detail: 'official_answer_proposed' });
    expect(p.h.usage.forTenant('a')).toEqual([]);
    expect(p.transport.sent).toHaveLength(0);
    const deps = {
      tasks: p.h.store,
      approvals: p.h.approvals,
      playbooks: p.h.playbooks,
      sender: p.sender,
      assuranceOnly: true,
    };
    expect(await watchApprovals(deps)).toMatchObject({ sent: 1 });
    expect(await watchApprovals(deps)).toMatchObject({ sent: 0 });
    expect(p.transport.sent).toHaveLength(1);
    expect(p.h.store.getTask(p.task.id)?.state).toBe('completed');
  });
  it('archived source blocks even already approved send; transport tampering blocked', async () => {
    const p = await pipeline();
    p.h.playbooks.archive('a', p.entry.id, 'owner');
    const deps = {
      tasks: p.h.store,
      approvals: p.h.approvals,
      playbooks: p.h.playbooks,
      sender: p.sender,
      assuranceOnly: true,
    };
    expect(await watchApprovals(deps)).toMatchObject({ sent: 0, skipped: 1 });
    expect(p.transport.sent).toHaveLength(0);
    await expect(
      p.sender.sendOnce({
        intentKey: 'untrusted',
        tenantId: 'a',
        taskId: p.task.id,
        action: 'reply_approved_faq',
        request: { chatId: '2', text: 'changed' },
        requesterRole: 'owner',
        requesterId: 'owner',
        approvalId: p.a.id,
        approvalArgs: p.a.proposedArgs,
      })
    ).rejects.toThrow('approval_transport_mismatch');
    expect(p.transport.sent).toHaveLength(0);
  });
});
