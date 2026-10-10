import { describe, expect, it } from 'vitest';
import { UsageLedger } from '../packages/observability/src/usage.js';
import { MockClassificationProvider, MockDraftProvider } from '../packages/models/src/providers.js';
import { runModelPipeline } from '../packages/models/src/pipeline.js';
import { BudgetLedger } from '../packages/policy/src/budget.js';
import { createRouterFromEnv, parseChain, type FetchImpl } from '../packages/models/src/router.js';

const CAPS = { maxCalls: 2, maxOutputTokens: 350, timeoutMs: 5000 };
const KNOW = [{ title: 'Staking', content: 'Stake via the dashboard.', sourceId: 'kb-1' }];

function json(content: unknown, status = 200) {
  return {
    status,
    headers: {
      get() {
        return null;
      },
    },
    json: async () => ({
      choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }],
      usage: { prompt_tokens: 50, completion_tokens: 20 },
    }),
  };
}

const CLS = { intent: 'support', urgency: 'normal', shouldEscalate: false, rationaleCode: 'test' };
const DRF = {
  responseText: 'Stake via the dashboard.',
  citedKnowledgeIds: ['kb-1'],
  uncertainty: 'low',
  needsHumanReview: false,
};

function scripted(
  calls: Array<{ match: string; respond: () => ReturnType<FetchImpl> extends Promise<infer R> ? R : never }>
): { fetchImpl: FetchImpl; count: () => number } {
  let n = 0;
  const fetchImpl: FetchImpl = async (_url, init) => {
    n += 1;
    const body = JSON.parse(init.body) as { model: string };
    const step = calls[Math.min(n - 1, calls.length - 1)];
    if (step && body.model.includes(step.match)) return step.respond();
    return json(CLS);
  };
  return { fetchImpl, count: () => n };
}

const ENV = {
  MODEL_ROUTER: 'multi',
  GROQ_API_KEY: 'g',
  GEMINI_API_KEY: 'ge',
  OPENROUTER_API_KEY: 'o',
  ROUTER_CLASSIFY_CHAIN: 'groq:aaa,groq:bbb',
  ROUTER_DRAFT_CHAIN: 'gemini:ccc',
};

describe('free-model router', () => {
  it('parses chains; off returns null; keyless router mode fails closed', () => {
    expect(parseChain('groq:openai/gpt-oss-20b,x:free')).toEqual([
      { provider: 'groq', model: 'openai/gpt-oss-20b' },
      { provider: 'openrouter', model: 'x:free' },
    ]);
    expect(parseChain('gemini-2.5-flash-lite,qwen/qwen3.8-27b')).toEqual([
      { provider: 'gemini', model: 'gemini-2.5-flash-lite' },
      { provider: 'groq', model: 'qwen/qwen3.8-27b' },
    ]);
    expect(createRouterFromEnv({ MODEL_ROUTER: 'off' }, new UsageLedger())).toBeNull();
    expect(() => createRouterFromEnv({ MODEL_ROUTER: 'multi' }, new UsageLedger())).toThrow(/no_keys/);
  });

  it('rotates on 429 to the next entry; attempts ledger-logged at $0', async () => {
    const usage = new UsageLedger();
    const s = scripted([
      {
        match: 'aaa',
        respond: () => ({ status: 429, headers: { get: () => null }, json: async () => ({}) }),
      },
      { match: 'bbb', respond: () => json(CLS) },
    ]);
    const router = createRouterFromEnv(ENV, usage, s.fetchImpl);
    if (!router) throw new Error('no router');
    const r = await router.classifier.classify({
      tenantId: 't1',
      taskId: 'task-1',
      messageText: 'How do I stake?',
      ruleSummaries: [],
    });
    expect(r.intent).toBe('support');
    expect(s.count()).toBe(2);
    const rows = usage.forTenant('t1');
    expect(rows.length).toBe(2);
    expect(rows.every((x) => x.estimatedCostUsd === 0)).toBe(true);
    expect(rows.every((x) => x.taskId === 'task-1')).toBe(true);
  });

  it('skips invalid JSON; exhausts to unavailable; pipeline falls back to mock safely', async () => {
    const usage = new UsageLedger();
    const bad: FetchImpl = async () => json('not json at all {{{');
    const router = createRouterFromEnv({ ...ENV, ROUTER_MAX_ATTEMPTS_PER_CALL: '1' }, usage, bad);
    if (!router) throw new Error('no router');
    await expect(
      router.classifier.classify({ tenantId: 't1', messageText: 'hi', ruleSummaries: [] })
    ).rejects.toThrow(/exhausted|unparseable|invalid/);

    // Rotation inside ONE provider call keeps callsMade=1, so the draft still proceeds.
    const usage2 = new UsageLedger();
    const s = scripted([
      {
        match: 'aaa',
        respond: () => ({ status: 429, headers: { get: () => null }, json: async () => ({}) }),
      },
      { match: 'bbb', respond: () => json(CLS) },
    ]);
    const router2 = createRouterFromEnv(ENV, usage2, s.fetchImpl);
    if (!router2) throw new Error('no router');
    const budgets = new BudgetLedger(5, 2);
    const pipe = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-9',
      messageText: 'How do I stake?',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: router2.classifier,
      classifierFallback: new MockClassificationProvider(),
      drafter: new MockDraftProvider(),
      budgets,
      usage: usage2,
      caps: CAPS,
      now: 1000,
    });
    expect(pipe.classification.intent).toBe('support');
    expect(pipe.callsMade).toBeLessThanOrEqual(2);
    expect(pipe.draft?.citedKnowledgeIds).toEqual(['kb-1']);
  });

  it('caches repeat classifications; cools down repeated failures; quota blocks before HTTP', async () => {
    const usage = new UsageLedger();
    const s = scripted([{ match: '', respond: () => json(CLS) }]);
    const router = createRouterFromEnv(ENV, usage, s.fetchImpl);
    if (!router) throw new Error('no router');
    await router.classifier.classify({ tenantId: 't1', messageText: 'same question?', ruleSummaries: [] });
    await router.classifier.classify({ tenantId: 't1', messageText: 'same question?', ruleSummaries: [] });
    expect(s.count()).toBe(1);
    expect(usage.forTenant('t1').some((r) => r.provider === 'cache')).toBe(true);

    const down: FetchImpl = async () => ({
      status: 500,
      headers: { get: () => null },
      json: async () => ({}),
    });
    const r2 = createRouterFromEnv(
      { ...ENV, ROUTER_CLASSIFY_CHAIN: 'groq:solo', ROUTER_ALLOW_AUTO_ROUTER: 'false' },
      new UsageLedger(),
      down
    );
    if (!r2) throw new Error('no router');
    for (let i = 0; i < 3; i++) {
      await expect(
        r2.classifier.classify({ tenantId: 't1', messageText: `q${i} ${'x'.repeat(i)}`, ruleSummaries: [] })
      ).rejects.toThrow();
    }
    expect(r2.shared.health.coolingDown(Date.now()).length).toBe(1);

    const r3 = createRouterFromEnv({ ...ENV, ROUTER_QUOTA_GROQ_DAY: '0' }, new UsageLedger(), s.fetchImpl);
    if (!r3) throw new Error('no router');
    await expect(
      r3.classifier.classify({ tenantId: 't1', messageText: 'fresh unique question here', ruleSummaries: [] })
    ).rejects.toThrow(/quota_exhausted|exhausted/);
  });

  it('drafts through the router with schema validation', async () => {
    const usage = new UsageLedger();
    const s = scripted([{ match: '', respond: () => json(DRF) }]);
    const router = createRouterFromEnv(ENV, usage, s.fetchImpl);
    if (!router) throw new Error('no router');
    const d = await router.drafter.draft({
      approvedKnowledge: KNOW,
      recentRelevantContext: [],
      userMessage: 'How stake?',
      responseStyle: 'clear',
      tenantId: 't1',
      taskId: 'task-d',
    });
    expect(d.citedKnowledgeIds).toEqual(['kb-1']);
  });
});
