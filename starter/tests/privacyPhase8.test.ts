import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../packages/db/src/store.js';
import { ApprovalStore } from '../packages/policy/src/approvals.js';
import { AuditLog } from '../packages/observability/src/audit.js';
import { UsageLedger } from '../packages/observability/src/usage.js';
import { PlaybookStore } from '../packages/knowledge/src/playbook.js';

const DAY = 24 * 60 * 60 * 1000;

describe('phase 8 privacy: retention and deletion', () => {
  it('purges audit/usage rows past the retention window, keeps fresh rows', () => {
    const audit = new AuditLog();
    audit.record({
      tenantId: 't1',
      actorType: 'system',
      actorId: 's',
      action: 'old',
      policyVersion: 'v',
      outcome: 'confirmed',
      createdAt: 1000,
    });
    audit.record({
      tenantId: 't1',
      actorType: 'system',
      actorId: 's',
      action: 'new',
      policyVersion: 'v',
      outcome: 'confirmed',
      createdAt: 1000 + 40 * DAY,
    });
    expect(audit.purgeOlderThan(1000 + 40 * DAY, 30 * DAY)).toBe(1);
    expect(audit.forTenant('t1').map((e) => e.action)).toEqual(['new']);

    const usage = new UsageLedger();
    usage.record({
      tenantId: 't1',
      taskId: 'a',
      provider: 'p',
      model: 'm',
      callType: 'draft',
      inputTokens: 1,
      outputTokens: 1,
      estimatedCostUsd: 0.001,
      latencyMs: 5,
      createdAt: 1000,
    });
    usage.record({
      tenantId: 't1',
      taskId: 'b',
      provider: 'p',
      model: 'm',
      callType: 'draft',
      inputTokens: 1,
      outputTokens: 1,
      estimatedCostUsd: 0.001,
      latencyMs: 5,
      createdAt: 1000 + 40 * DAY,
    });
    expect(usage.purgeOlderThan(1000 + 40 * DAY, 30 * DAY)).toBe(1);
    expect(usage.forTenant('t1').length).toBe(1);
  });

  it('workspace deletion removes every tenant row and nothing else', () => {
    const store = new InMemoryStore();
    store.addConnection({ tenantId: 'tGone', botId: 'b', chatId: '1', status: 'active' });
    store.addConnection({ tenantId: 'tStay', botId: 'b', chatId: '2', status: 'active' });
    const ins = store.insertUpdate({
      tenantId: 'tGone',
      botId: 'b',
      updateId: 1,
      chatId: '1',
      payloadHash: 'h',
      now: 1,
    });
    store.createTask({
      tenantId: 'tGone',
      updateRowId: ins.row.id,
      taskType: 't',
      idempotencyKey: 'k-gone',
      now: 1,
    });
    const ins2 = store.insertUpdate({
      tenantId: 'tStay',
      botId: 'b',
      updateId: 2,
      chatId: '2',
      payloadHash: 'h',
      now: 1,
    });
    store.createTask({
      tenantId: 'tStay',
      updateRowId: ins2.row.id,
      taskType: 't',
      idempotencyKey: 'k-stay',
      now: 1,
    });

    const approvals = new ApprovalStore();
    approvals.create({ tenantId: 'tGone', taskId: 'x', action: 'ban_member', proposedArgs: {} });
    approvals.create({ tenantId: 'tStay', taskId: 'y', action: 'ban_member', proposedArgs: {} });

    const audit = new AuditLog();
    audit.record({
      tenantId: 'tGone',
      actorType: 'manager',
      actorId: 'u',
      action: 'a',
      policyVersion: 'v',
      outcome: 'confirmed',
    });
    audit.record({
      tenantId: 'tStay',
      actorType: 'manager',
      actorId: 'u',
      action: 'a',
      policyVersion: 'v',
      outcome: 'confirmed',
    });

    const usage = new UsageLedger();
    usage.record({
      tenantId: 'tGone',
      taskId: 'x',
      provider: 'p',
      model: 'm',
      callType: 'draft',
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: 0,
    });
    usage.record({
      tenantId: 'tStay',
      taskId: 'y',
      provider: 'p',
      model: 'm',
      callType: 'draft',
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: 0,
    });

    const playbooks = new PlaybookStore();
    playbooks.create({ tenantId: 'tGone', title: 't', content: 'c' });
    playbooks.create({ tenantId: 'tStay', title: 't', content: 'c' });

    store.deleteTenant('tGone');
    approvals.deleteTenant('tGone');
    audit.deleteTenant('tGone');
    usage.deleteTenant('tGone');
    playbooks.deleteTenant('tGone');

    expect(store.count()).toEqual({ updates: 1, tasks: 1 });
    expect(approvals.pendingForTenant('tGone')).toEqual([]);
    expect(approvals.pendingForTenant('tStay').length).toBe(1);
    expect(audit.forTenant('tGone')).toEqual([]);
    expect(audit.forTenant('tStay').length).toBe(1);
    expect(usage.forTenant('tGone')).toEqual([]);
    expect(playbooks.approvedForTenant('tStay')).toEqual([]);
  });
});
