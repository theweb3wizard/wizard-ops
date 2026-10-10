import { describe, expect, it } from 'vitest';
import { authorizeRequest } from '../packages/policy/src/guard.js';
import { ApprovalStore } from '../packages/policy/src/approvals.js';
import { BudgetLedger } from '../packages/policy/src/budget.js';
import { MembershipStore } from '../packages/policy/src/memberships.js';
import { RateLimiter } from '../packages/policy/src/rateLimit.js';
import { SwitchState } from '../packages/policy/src/switches.js';
import { canApprove } from '../packages/policy/src/roles.js';
import { InMemoryStore } from '../packages/db/src/store.js';

function deps() {
  return { switches: new SwitchState(), budgets: new BudgetLedger(5, 2), limiter: new RateLimiter(100) };
}

describe('phase 2 policy boundary', () => {
  it('a model proposal cannot bypass a denial (ban stays gated)', () => {
    const d = authorizeRequest(
      { tenantId: 't1', userId: 'u1', role: 'admin', action: 'ban_member', autoReplyEnabled: true },
      deps()
    );
    expect(d.allowed).toBe(false);
    expect(d.requiresApproval).toBe(true);
  });

  it('unknown actions deny by default; critical never model-authorized', () => {
    const d1 = authorizeRequest(
      { tenantId: 't1', userId: 'u1', role: 'owner', action: 'nuke_everything', autoReplyEnabled: true },
      deps()
    );
    expect(d1.allowed).toBe(false);
    const d2 = authorizeRequest(
      { tenantId: 't1', userId: 'u1', role: 'owner', action: 'transfer_ownership', autoReplyEnabled: true },
      deps()
    );
    expect(d2.allowed).toBe(false);
  });

  it('kill switch and tenant pause block side effects', () => {
    const d = deps();
    d.switches.pauseTenant('t1', 'owner-1', 1000);
    const paused = authorizeRequest(
      { tenantId: 't1', userId: 'u1', role: 'owner', action: 'reply_approved_faq', autoReplyEnabled: true },
      d
    );
    expect(paused.allowed).toBe(false);

    d.switches.killGlobal('ops', 1001);
    const killed = authorizeRequest(
      { tenantId: 't2', userId: 'u2', role: 'owner', action: 'summarize', autoReplyEnabled: true },
      d
    );
    expect(killed.allowed).toBe(false);
    expect(() => d.switches.checkExecutable('t2')).toThrow();
  });

  it('expired, replayed, and wrong-scope approvals cannot execute', () => {
    const store = new ApprovalStore();
    const args = { chatId: 'c1', text: 'hello' };
    const rec = store.create({
      tenantId: 't1',
      taskId: 'task-1',
      action: 'ban_member',
      proposedArgs: args,
      ttlMs: 1000,
      now: 1000,
    });
    store.approve('t1', rec.id, 'owner-1', 'owner', 1500);

    // Wrong args.
    expect(() =>
      store.consumeForExecution({
        tenantId: 't1',
        approvalId: rec.id,
        taskId: 'task-1',
        action: 'ban_member',
        actualArgs: { chatId: 'c1', text: 'different' },
        now: 1600,
      })
    ).toThrow(/args_mismatch/);

    // Wrong task / wrong tenant.
    expect(() =>
      store.consumeForExecution({
        tenantId: 't1',
        approvalId: rec.id,
        taskId: 'task-OTHER',
        action: 'ban_member',
        actualArgs: args,
        now: 1600,
      })
    ).toThrow(/wrong_task/);
    expect(() =>
      store.consumeForExecution({
        tenantId: 't2',
        approvalId: rec.id,
        taskId: 'task-1',
        action: 'ban_member',
        actualArgs: args,
        now: 1600,
      })
    ).toThrow(/not_found/);

    // Correct execution consumes single-use.
    store.consumeForExecution({
      tenantId: 't1',
      approvalId: rec.id,
      taskId: 'task-1',
      action: 'ban_member',
      actualArgs: args,
      now: 1600,
    });
    expect(() =>
      store.consumeForExecution({
        tenantId: 't1',
        approvalId: rec.id,
        taskId: 'task-1',
        action: 'ban_member',
        actualArgs: args,
        now: 1601,
      })
    ).toThrow(/not_approved/);

    // Expired approval cannot execute.
    const rec2 = store.create({
      tenantId: 't1',
      taskId: 'task-2',
      action: 'kick_member',
      proposedArgs: args,
      ttlMs: 500,
      now: 1000,
    });
    store.approve('t1', rec2.id, 'owner-1', 'owner', 1200);
    expect(() =>
      store.consumeForExecution({
        tenantId: 't1',
        approvalId: rec2.id,
        taskId: 'task-2',
        action: 'kick_member',
        actualArgs: args,
        now: 5000,
      })
    ).toThrow(/expired/);
  });

  it('role matrix: viewer cannot approve; moderator scoped; owner full', () => {
    expect(canApprove('viewer', 'ban_member')).toBe(false);
    expect(canApprove('moderator', 'mute_member')).toBe(true);
    expect(canApprove('moderator', 'ban_member')).toBe(false);
    expect(canApprove('owner', 'ban_member')).toBe(true);
    const members = new MembershipStore();
    members.set('t1', 'u-view', 'viewer');
    expect(members.roleOf('t1', 'u-view')).toBe('viewer');
    expect(members.roleOf('t1', 'ghost')).toBeNull();
  });

  it('tenant A cannot access tenant B rows through scoped getters', () => {
    const store = new InMemoryStore();
    store.addConnection({ tenantId: 'tA', botId: 'b', chatId: '1', status: 'active' });
    const ins = store.insertUpdate({
      tenantId: 'tA',
      botId: 'b',
      updateId: 1,
      chatId: '1',
      payloadHash: 'h',
      now: 1,
    });
    const { task } = store.createTask({
      tenantId: 'tA',
      updateRowId: ins.row.id,
      taskType: 'incoming_message',
      idempotencyKey: 'k1',
      now: 1,
    });
    expect(store.getTaskScoped('tB', task.id)).toBeNull();
    expect(store.getUpdateScoped('tB', 'b', 1)).toBeNull();
    expect(store.getTaskScoped('tA', task.id)?.id).toBe(task.id);
  });

  it('rate limits and budgets block before spend', () => {
    const limiter = new RateLimiter(2, 60_000);
    expect(limiter.check(['t1'], 1000).allowed).toBe(true);
    expect(limiter.check(['t1'], 1001).allowed).toBe(true);
    expect(limiter.check(['t1'], 1002).allowed).toBe(false);

    const budgets = new BudgetLedger(0.01, 10);
    const d = { switches: new SwitchState(), budgets, limiter: new RateLimiter(100) };
    const blocked = authorizeRequest(
      {
        tenantId: 't1',
        userId: 'u1',
        role: 'owner',
        action: 'summarize',
        autoReplyEnabled: true,
        estimateUsd: 5,
      },
      d
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toMatch(/budget/i);
  });
});
