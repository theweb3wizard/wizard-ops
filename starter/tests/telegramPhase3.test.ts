import { describe, expect, it } from 'vitest';
import { MockTelegramAdapter } from '../packages/telegram/src/adapter.js';
import { SafeSender } from '../packages/telegram/src/sender.js';
import { ApprovalStore } from '../packages/policy/src/approvals.js';
import { AuditLog } from '../packages/observability/src/audit.js';
import { BudgetLedger } from '../packages/policy/src/budget.js';
import { RateLimiter } from '../packages/policy/src/rateLimit.js';
import { SwitchState } from '../packages/policy/src/switches.js';

function harness() {
  const transport = new MockTelegramAdapter();
  const approvals = new ApprovalStore();
  const audit = new AuditLog();
  const switches = new SwitchState();
  const guardDeps = { switches, budgets: new BudgetLedger(5, 2), limiter: new RateLimiter(100) };
  const sender = new SafeSender(transport, approvals, audit, switches, guardDeps);
  return { transport, approvals, audit, switches, sender };
}

const REQ = { chatId: '1001', text: 'Approved answer' };

describe('phase 3 safe execution', () => {
  it('only allowlisted authorized actions reach Telegram', async () => {
    const { sender, transport } = harness();
    await sender.sendOnce({
      intentKey: 'k-1',
      tenantId: 't1',
      taskId: 'task-1',
      action: 'reply_approved_faq',
      request: REQ,
      requesterRole: 'owner',
      requesterId: 'u1',
      autoReplyEnabled: true,
    });
    expect(transport.sent.length).toBe(1);

    await expect(
      sender.sendOnce({
        intentKey: 'k-2',
        tenantId: 't1',
        taskId: 'task-2',
        action: 'publish_announcement',
        request: REQ,
        requesterRole: 'owner',
        requesterId: 'u1',
      })
    ).rejects.toThrow(/approval_required/);
    expect(transport.sent.length).toBe(1);

    await expect(
      sender.sendOnce({
        intentKey: 'k-3',
        tenantId: 't1',
        taskId: 'task-3',
        action: 'summarize',
        request: REQ,
        requesterRole: 'owner',
        requesterId: 'u1',
      })
    ).rejects.toThrow(/unsupported_transport/);
  });

  it('approved gated action executes exactly the approved args; duplicates do not resend', async () => {
    const { sender, approvals, transport, audit } = harness();
    const approvalArgs = { chatId: '1001', text: 'Approved answer' };
    // publish_announcement has a transport mapping and is approval-gated.
    const rec = approvals.create({
      tenantId: 't1',
      taskId: 'task-9',
      action: 'publish_announcement',
      proposedArgs: approvalArgs,
      now: 1000,
    });
    approvals.approve('t1', rec.id, 'owner-1', 'owner', 1100);

    const first = await sender.sendOnce({
      intentKey: 'k-9',
      tenantId: 't1',
      taskId: 'task-9',
      action: 'publish_announcement',
      request: REQ,
      requesterRole: 'owner',
      requesterId: 'u1',
      approvalId: rec.id,
      approvalArgs,
      now: 1200,
    });
    expect(first.state).toBe('confirmed');
    const second = await sender.sendOnce({
      intentKey: 'k-9',
      tenantId: 't1',
      taskId: 'task-9',
      action: 'publish_announcement',
      request: REQ,
      requesterRole: 'owner',
      requesterId: 'u1',
      approvalId: rec.id,
      approvalArgs,
      now: 1200,
    });
    expect(second.state).toBe('confirmed');
    expect(transport.sent.length).toBe(1);
    expect(audit.forTenant('t2')).toEqual([]);
    expect(audit.forTenant('t1').map((e) => e.outcome)).toContain('confirmed');
  });

  it('transient failure becomes ambiguous and refuses blind retry until reconciled', async () => {
    const { sender, transport } = harness();
    transport.enqueue({ kind: 'transient', retryAfterMs: 1000 });
    await expect(
      sender.sendOnce({
        intentKey: 'k-amb',
        tenantId: 't1',
        taskId: 'task-a',
        action: 'reply_approved_faq',
        request: REQ,
        requesterRole: 'owner',
        requesterId: 'u1',
        autoReplyEnabled: true,
      })
    ).rejects.toThrow(/ambiguous_send/);
    await expect(
      sender.sendOnce({
        intentKey: 'k-amb',
        tenantId: 't1',
        taskId: 'task-a',
        action: 'reply_approved_faq',
        request: REQ,
        requesterRole: 'owner',
        requesterId: 'u1',
        autoReplyEnabled: true,
      })
    ).rejects.toThrow(/reconcile_required/);
    expect(transport.sent.length).toBe(0);
    sender.reconcileAmbiguous('k-amb', false);
  });

  it('kill switch blocks sends; live adapter requires a token', async () => {
    const { sender, switches } = harness();
    switches.pauseTenant('t1', 'owner-1');
    await expect(
      sender.sendOnce({
        intentKey: 'k-p',
        tenantId: 't1',
        taskId: 'task-p',
        action: 'reply_approved_faq',
        request: REQ,
        requesterRole: 'owner',
        requesterId: 'u1',
        autoReplyEnabled: true,
      })
    ).rejects.toThrow(/blocked/);
    const { LiveTelegramAdapter } = await import('../packages/telegram/src/adapter.js');
    expect(() => new LiveTelegramAdapter(undefined)).toThrow(/missing_bot_token/);
  });
});
