// Synthetic end-to-end through LIVE components (Neon + Telegram API).
// Uses a fake chat id: the send must fail gracefully (400) with no crash, no duplicate.
const fs = require('fs');
const path = require('path');
const ROOT = 'C:\\Users\\KHALID PC\\Documents\\AI Agents\\Wizard_Ops_Project\\starter';
function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const line = raw.replace(/\r/g, '');
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}
async function main() {
  const env = loadEnv();
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(env.DATABASE_URL);
  const dist = (p) => require(path.join(ROOT, 'dist', p));
  const { PgTaskStore, PgPlaybooks, PgApprovals, PgAudit, PgUsage } = dist('packages/db/src/pg.js');
  const { intakeUpdate } = dist('packages/workflows/src/intake.js');
  const { processTask, MapMessageSource } = dist('packages/workflows/src/processor.js');
  const { MockClassificationProvider, MockDraftProvider } = dist('packages/models/src/providers.js');
  const { LiveTelegramAdapter } = dist('packages/telegram/src/adapter.js');
  const { SafeSender } = dist('packages/telegram/src/sender.js');
  const { BudgetLedger } = dist('packages/policy/src/budget.js');
  const { RateLimiter } = dist('packages/policy/src/rateLimit.js');
  const { SwitchState } = dist('packages/policy/src/switches.js');
  const { MetricsBoard } = dist('packages/observability/src/metrics.js');
  const { createMemorySink } = dist('packages/observability/src/events.js');
  const { InMemoryQueue } = dist('packages/queue/src/queue.js');

  const TENANT = '00000000-0000-0000-0000-000000000001';
  const tasks = new PgTaskStore(sql);
  const playbooks = new PgPlaybooks(sql);
  const approvals = new PgApprovals(sql);
  const audit = new PgAudit(sql);
  const usage = new PgUsage(sql);
  await tasks.ensureTenant(TENANT, 'pilot');

  const botId = '8844248980';
  const chatId = '999999999';
  await tasks.addConnection({ tenantId: TENANT, botId, chatId, status: 'active' });
  const created = await playbooks.create({
    tenantId: TENANT,
    title: 'e2e probe note',
    content: 'Probe content for live path verification.',
    createdBy: 'e2e',
  });
  await playbooks.approve(TENANT, created.id, 'e2e');

  const updateId = 800000 + Math.floor(Math.random() * 9000);
  const update = {
    update_id: updateId,
    message: {
      message_id: updateId,
      chat: { id: Number(chatId) },
      from: { id: 4242 },
      text: 'probe: how do I stake tokens here?',
    },
  };
  const outcome = await intakeUpdate(update, {
    store: tasks,
    queue: new InMemoryQueue(),
    sink: createMemorySink(),
    botId,
    now: () => Date.now(),
  });
  console.log('e2e_intake accepted=' + outcome.accepted + ' task=' + (outcome.taskId ? 'yes' : 'none'));

  const transport = new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN, 15000);
  const switches = new SwitchState();
  const budgets = new BudgetLedger(5, 2);
  const limiter = new RateLimiter(100);
  const sender = new SafeSender(transport, approvals, audit, switches, { switches, budgets, limiter });
  const messages = new MapMessageSource();
  messages.set(outcome.taskId, { text: 'probe: how do I stake tokens here?', chatId, updateId });
  const ctx = {
    store: tasks,
    playbooks,
    approvals,
    audit,
    usage,
    budgets,
    switches,
    guardDeps: { switches, budgets, limiter },
    limiter,
    sender,
    classifier: new MockClassificationProvider(),
    classifierFallback: new MockClassificationProvider(),
    drafter: new MockDraftProvider(),
    messages,
    metrics: new MetricsBoard(),
    settings: { autoReplyEnabled: false, responseStyle: 'clear', processorRole: 'owner', processorId: 'e2e' },
  };
  const res = await processTask(outcome.taskId, 'e2e-1', ctx);
  console.log('e2e_process=' + (res.done ? res.state + '/' + res.detail : res.reason));
  const pend = await approvals.pendingForTenant(TENANT);
  console.log('e2e_pending_approvals=' + pend.filter((a) => a.taskId === outcome.taskId).length);

  // Approve the draft -> watcher path attempts a real send to a fake chat -> must fail gracefully.
  const mine = pend.find((a) => a.taskId === outcome.taskId);
  await approvals.approve(TENANT, mine.id, 'e2e-owner', 'owner');
  // Let sendOnce itself consume the approval (single-use path), exercising the live transport.
  try {
    await sender.sendOnce({
      intentKey: 'e2e:' + mine.id,
      tenantId: TENANT,
      taskId: outcome.taskId,
      action: 'reply_approved_faq',
      request: { chatId, text: mine.proposedArgs.text },
      requesterRole: 'owner',
      requesterId: 'e2e-owner',
      approvalId: mine.id,
      approvalArgs: mine.proposedArgs,
    });
    console.log('e2e_send=unexpected_success');
  } catch (e) {
    console.log('e2e_send_failed_gracefully=' + String(e.message).slice(0, 120));
  }
  const urec = await usage.forTenant(TENANT);
  console.log('e2e_usage_rows_for_task=' + urec.filter((u) => u.taskId === outcome.taskId).length);
  const arec = await audit.forTenant(TENANT);
  console.log('e2e_audit_rows_present=' + (arec.length > 0));
}
main().catch((e) => console.log('e2e_fatal=' + e.message));
