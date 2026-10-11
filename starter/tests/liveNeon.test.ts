import { describe, expect, it } from 'vitest';

/**
 * Live Neon integration. Runs only with DATABASE_URL in the environment
 * (see scripts/test-live.cjs); otherwise skips. Never logs secrets.
 */

const URL = process.env.DATABASE_URL ?? null;

describe('live neon integration', () => {
  it('persists intake, tasks, approvals, playbooks, audit, usage', async () => {
    if (!URL) return;
    const { neon } = await import('@neondatabase/serverless');
    const { PgTaskStore, PgPlaybooks, PgApprovals, PgAudit, PgUsage } =
      await import('../packages/db/src/pg.js');
    const sql = neon(URL);
    const tasks = new PgTaskStore(sql);
    const playbooks = new PgPlaybooks(sql);
    const approvals = new PgApprovals(sql);
    const audit = new PgAudit(sql);
    const usage = new PgUsage(sql);

    const tenant = '00000000-0000-0000-0000-000000000002';
    await tasks.ensureTenant(tenant, 'itest');
    await tasks.addConnection({ tenantId: tenant, botId: 'itest-bot', chatId: 'chat-1', status: 'active' });
    expect(await tasks.resolveTenant('itest-bot', 'chat-1')).toMatchObject({ tenantId: tenant });

    const updateId = 900000 + Math.floor(Math.random() * 9000);
    const ins1 = await tasks.insertUpdate({
      tenantId: tenant,
      botId: 'itest-bot',
      updateId,
      chatId: 'chat-1',
      payloadHash: 'h',
    });
    expect(ins1.duplicate).toBe(false);
    const ins2 = await tasks.insertUpdate({
      tenantId: tenant,
      botId: 'itest-bot',
      updateId,
      chatId: 'chat-1',
      payloadHash: 'h',
    });
    expect(ins2.duplicate).toBe(true);
    expect(ins2.row.id).toBe(ins1.row.id);

    const key = `itest:${updateId}`;
    const t1 = await tasks.createTask({
      tenantId: tenant,
      updateRowId: ins1.row.id,
      taskType: 'incoming_message',
      idempotencyKey: key,
    });
    expect(t1.duplicate).toBe(false);
    const t2 = await tasks.createTask({
      tenantId: tenant,
      updateRowId: ins1.row.id,
      taskType: 'incoming_message',
      idempotencyKey: key,
    });
    expect(t2.duplicate).toBe(true);

    // Real flow: intake publishes to the queue, moving received -> queued.
    await tasks.transitionTask(t1.task.id, 'queued', Date.now());
    const claimed = await tasks.claimTask(t1.task.id, 'w1', Date.now(), 60000);
    expect(claimed?.state).toBe('processing');
    expect(await tasks.claimTask(t1.task.id, 'w2', Date.now(), 60000)).toBeNull();
    await tasks.transitionTask(t1.task.id, 'needs_approval', Date.now());
    expect((await tasks.getTaskScoped(tenant, t1.task.id))?.state).toBe('needs_approval');
    expect(await tasks.getTaskScoped('00000000-0000-0000-0000-000000000003', t1.task.id)).toBeNull();

    const entry = await playbooks.create({
      tenantId: tenant,
      title: 'Fees',
      content: 'Fees are 2%.',
      createdBy: 'itest',
    });
    await playbooks.approve(tenant, entry.id, 'itest-owner');
    expect((await playbooks.approvedForTenant(tenant)).length).toBeGreaterThan(0);

    const appr = await approvals.create({
      tenantId: tenant,
      taskId: t1.task.id,
      action: 'ban_member',
      proposedArgs: { user: 'u9' },
    });
    const got = await approvals.get(tenant, appr.id);
    expect(got?.action).toBe('ban_member');
    await approvals.approve(tenant, appr.id, 'owner-1', 'owner');
    const consumed = await approvals.consumeForExecution({
      tenantId: tenant,
      approvalId: appr.id,
      taskId: t1.task.id,
      action: 'ban_member',
      actualArgs: { user: 'u9' },
    });
    expect(consumed.status).toBe('executed');

    await audit.record({
      tenantId: tenant,
      actorType: 'system',
      actorId: 'itest',
      action: 'itest',
      policyVersion: 'v',
      outcome: 'confirmed',
    });
    expect((await audit.forTenant(tenant)).length).toBeGreaterThan(0);
    await usage.record({
      tenantId: tenant,
      taskId: t1.task.id,
      provider: 'itest',
      model: 'm',
      callType: 'draft',
      inputTokens: 10,
      outputTokens: 5,
      estimatedCostUsd: 0,
    });
    expect(await usage.totalCostFor(tenant)).toBeGreaterThanOrEqual(0);

    await tasks.transitionTask(t1.task.id, 'processing', Date.now());
    await tasks.transitionTask(t1.task.id, 'completed', Date.now());
    expect((await tasks.getTask(t1.task.id))?.state).toBe('completed');
  }, 90000);
});
