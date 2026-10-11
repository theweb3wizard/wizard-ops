import { describe, expect, it } from 'vitest';
import { BudgetLedger } from '../packages/policy/src/budget.js';
import { UsageLedger } from '../packages/observability/src/usage.js';
import {
  MockClassificationProvider,
  MockDraftProvider,
  estimateCostUsd,
  type ClassificationProvider,
} from '../packages/models/src/providers.js';
import { runModelPipeline } from '../packages/models/src/pipeline.js';

const CAPS = { maxCalls: 2, maxOutputTokens: 350, timeoutMs: 5000 };
const KNOW = [{ title: 'Staking', content: 'Stake via the official dashboard.', sourceId: 'kb-1' }];

function setup() {
  return {
    classifier: new MockClassificationProvider(),
    fallback: new MockClassificationProvider(),
    drafter: new MockDraftProvider(),
    budgets: new BudgetLedger(5, 2),
    usage: new UsageLedger(),
  };
}

describe('phase 4 bounded model pipeline', () => {
  it('mock providers pass contracts; usage recorded with model/version/cost', async () => {
    const s = setup();
    const r = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-1',
      messageText: 'How do I stake?',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear and helpful',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: s.drafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r.classification.intent).toBe('support');
    expect(r.draft?.citedKnowledgeIds).toEqual(['kb-1']);
    expect(r.callsMade).toBeLessThanOrEqual(2);
    const rows = s.usage.forTenant('t1');
    expect(rows.length).toBe(2);
    expect(rows[0].model).toBeTruthy();
    // Mock legs are free: usage rows record tokens with $0 cost.
    expect(s.usage.totalCostFor('t1')).toBe(0);
    expect(estimateCostUsd('gpt-6-luna', 1200, 250)).toBeCloseTo(0.00012 + 0.000125, 8);
  });

  it('no knowledge -> no answer, escalate (never invents facts)', async () => {
    const s = setup();
    const r = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-2',
      messageText: 'What is the secret token price?',
      ruleSummaries: [],
      knowledge: [],
      recentContext: [],
      responseStyle: 'clear',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: s.drafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r.draft).toBeNull();
    expect(r.escalate).toBe(true);
    expect(s.drafter.calls).toBe(0);
  });

  it('over-budget blocks before any provider call', async () => {
    const s = setup();
    s.budgets = new BudgetLedger(0, 0);
    const r = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-3',
      messageText: 'hi',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: s.drafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r.draft).toBeNull();
    expect(r.escalate).toBe(true);
    expect(s.classifier.calls).toBe(0);
    expect(s.usage.forTenant('t1')).toEqual([]);
  });

  it('provider failure degrades to safe escalate; invalid draft rejected', async () => {
    const s = setup();
    const failing: ClassificationProvider = {
      name: 'boom',
      classify: async () => {
        throw new Error('down');
      },
    };
    const r = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-4',
      messageText: 'hello',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: failing,
      classifierFallback: s.fallback,
      drafter: s.drafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r.escalate).toBe(true);

    const badDrafter = { name: 'bad', draft: async () => ({ bogus: true }) } as unknown as typeof s.drafter;
    const r2 = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-5',
      messageText: 'How do I stake?',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: badDrafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r2.draft).toBeNull();
    expect(r2.reason).toBe('invalid_draft_output');
  });

  it('ungrounded citations rejected; call caps enforced', async () => {
    const s = setup();
    const liar = {
      name: 'liar',
      draft: async () => ({
        responseText: 'Fake answer',
        citedKnowledgeIds: ['kb-EVIL'],
        uncertainty: 'low',
        needsHumanReview: false,
      }),
    } as unknown as typeof s.drafter;
    const r = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-6',
      messageText: 'How do I stake?',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: liar,
      budgets: s.budgets,
      usage: s.usage,
      caps: CAPS,
      now: 1000,
    });
    expect(r.draft).toBeNull();
    expect(r.reason).toBe('ungrounded_citation');

    const r2 = await runModelPipeline({
      tenantId: 't1',
      taskId: 'task-7',
      messageText: 'How do I stake?',
      ruleSummaries: [],
      knowledge: KNOW,
      recentContext: [],
      responseStyle: 'clear',
      classifier: s.classifier,
      classifierFallback: s.fallback,
      drafter: s.drafter,
      budgets: s.budgets,
      usage: s.usage,
      caps: { maxCalls: 1, maxOutputTokens: 350, timeoutMs: 1000 },
      now: 1000,
    });
    expect(r2.draft).toBeNull();
    expect(r2.reason).toMatch(/call_cap/);
  });
});
