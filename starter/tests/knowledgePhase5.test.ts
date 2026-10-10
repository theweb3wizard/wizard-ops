import { describe, expect, it } from 'vitest';
import { PlaybookStore } from '../packages/knowledge/src/playbook.js';
import { retrieve } from '../packages/knowledge/src/retrieval.js';
import { CorrectionLoop } from '../packages/knowledge/src/corrections.js';
import { evaluateRegressions } from '../packages/knowledge/src/regressions.js';

describe('phase 5 knowledge and corrections', () => {
  it('versioned approve/edit/rollback; absent knowledge never invents facts', () => {
    const store = new PlaybookStore();
    const e = store.create({
      tenantId: 't1',
      title: 'Staking',
      content: 'Stake via dashboard.',
      createdBy: 'u1',
      now: 1000,
    });
    expect(e.status).toBe('draft');
    expect(store.approvedForTenant('t1')).toEqual([]);
    store.approve('t1', e.id, 'owner-1', 1100);
    expect(store.approvedForTenant('t1').length).toBe(1);

    store.edit('t1', e.id, 'u1', { content: 'Stake via dashboard v2.' }, 1200);
    expect(store.get('t1', e.id)?.version).toBe(2);
    expect(store.get('t1', e.id)?.status).toBe('draft');

    store.rollback('t1', e.id, 'owner-1', 1, 1300);
    expect(store.get('t1', e.id)?.version).toBe(3);
    expect(store.get('t1', e.id)?.content).toBe('Stake via dashboard.');
    expect(store.versionsFor('t1', e.id).length).toBeGreaterThanOrEqual(4);
    expect(store.get('t2', e.id)).toBeNull();
  });

  it('retrieval is same-tenant, thresholded, with explicit no-result', () => {
    const store = new PlaybookStore();
    const a = store.create({
      tenantId: 't1',
      title: 'Staking guide',
      content: 'Stake tokens via the official dashboard app.',
      createdBy: 'u1',
    });
    store.approve('t1', a.id, 'owner-1');
    const b = store.create({
      tenantId: 't2',
      title: 'Staking guide',
      content: 'Totally different private facts here.',
      createdBy: 'u2',
    });
    store.approve('t2', b.id, 'owner-2');

    const hit = retrieve(
      'how do I stake tokens?',
      [...store.approvedForTenant('t1'), ...store.approvedForTenant('t2')],
      't1'
    );
    expect(hit.found).toBe(true);
    expect(hit.results[0].entry.tenantId).toBe('t1');

    const miss = retrieve(
      'what is the meaning of life and quantum baking?',
      store.approvedForTenant('t1'),
      't1'
    );
    expect(miss.found).toBe(false);
    expect(miss.confidence).toBe('low');
  });

  it('correction proposes; approval publishes; rejection leaves content unchanged', async () => {
    const store = new PlaybookStore();
    const loop = new CorrectionLoop();
    const e = store.create({ tenantId: 't1', title: 'Fees', content: 'Fees are 1%.', createdBy: 'u1' });
    store.approve('t1', e.id, 'owner-1');

    loop.recordCorrection({
      tenantId: 't1',
      taskId: 'task-1',
      playbookVersion: 1,
      reason: 'wrong_fact',
      scope: 'update_entry',
      note: 'Fees are now 2%.',
    });
    const prop = loop.propose({
      tenantId: 't1',
      entryId: e.id,
      beforeJson: { title: 'Fees', content: 'Fees are 1%.' },
      afterJson: { title: 'Fees', content: 'Fees are 2% since March.' },
      reason: 'manager correction',
      proposedBy: 'owner-1',
    });
    expect(prop.status).toBe('proposed');
    expect(store.get('t1', e.id)?.content).toBe('Fees are 1%.');

    loop.approve('t1', prop.id, 'owner-1', store);
    expect(store.get('t1', e.id)?.content).toBe('Fees are 2% since March.');
    expect(store.get('t1', e.id)?.status).toBe('approved');

    const prop2 = loop.propose({
      tenantId: 't1',
      entryId: e.id,
      beforeJson: { title: 'Fees', content: 'Fees are 2% since March.' },
      afterJson: { title: 'Fees', content: 'Fees are 99%.' },
      reason: 'bad edit',
      proposedBy: 'owner-1',
    });
    loop.reject('t1', prop2.id, 'owner-1');
    expect(store.get('t1', e.id)?.content).toBe('Fees are 2% since March.');

    // Regression: corrected fact answers the repeated question.
    const before = await evaluateRegressions(
      [{ id: 'r1', tenantId: 't1', prompt: 'what are fees?', expectedSourceId: e.id, category: 'fees' }],
      async () => 'abstain'
    );
    expect(before.repeatErrorRate).toBe(1);
    const after = await evaluateRegressions(
      [{ id: 'r1', tenantId: 't1', prompt: 'what are fees?', expectedSourceId: e.id, category: 'fees' }],
      async () => e.id
    );
    expect(after.passRate).toBe(1);
  });

  it('no cross-tenant learning: corrections stay scoped', () => {
    const loop = new CorrectionLoop();
    loop.recordCorrection({
      tenantId: 'tA',
      taskId: 'x',
      playbookVersion: null,
      reason: 'wrong_fact',
      scope: 'once',
      note: 'private',
    });
    expect(loop.correctionsFor('tB')).toEqual([]);
    expect(loop.correctionsFor('tA').length).toBe(1);
  });
});
