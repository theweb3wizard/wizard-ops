// Live single-process runner: Telegram long-polling -> Neon intake -> bounded processor
// -> real sends; hosts the operations API for the dashboard. No secrets in this file.
// Usage: node scripts/run-live.cjs (reads starter/.env)
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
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
  const { createRouterFromEnv } = dist('packages/models/src/router.js');
  const { MockTelegramAdapter, LiveTelegramAdapter } = dist('packages/telegram/src/adapter.js');
  const { SafeSender } = dist('packages/telegram/src/sender.js');
  const { ApprovalStore } = dist('packages/policy/src/approvals.js');
  const { AuditLog } = dist('packages/observability/src/audit.js');
  const { MetricsBoard } = dist('packages/observability/src/metrics.js');
  const { BudgetLedger } = dist('packages/policy/src/budget.js');
  const { RateLimiter } = dist('packages/policy/src/rateLimit.js');
  const { SwitchState } = dist('packages/policy/src/switches.js');
  const { MembershipStore } = dist('packages/policy/src/memberships.js');
  const { createMemorySink } = dist('packages/observability/src/events.js');
  const { InMemoryQueue } = dist('packages/queue/src/queue.js');
  const { createApi } = dist('apps/worker/src/api.js');
  const { Hono } = require('hono');

  const TENANT = '00000000-0000-0000-0000-000000000001';
  const AUTO_MAP = env.LOCAL_SINGLE_TENANT === '1';

  const tasks = new PgTaskStore(sql);
  const playbooks = new PgPlaybooks(sql);
  const approvals = new PgApprovals(sql);
  const audit = new PgAudit(sql);
  const usage = new PgUsage(sql);
  const queue = new InMemoryQueue();
  const sink = createMemorySink();
  const switches = new SwitchState();
  const limiter = new RateLimiter(100);
  const members = new MembershipStore();
  const budgets = new BudgetLedger(
    Number(env.DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD || 5),
    Number(env.GLOBAL_DAILY_AI_BUDGET_USD || 2)
  );
  budgets.reconcile(TENANT, await usage.totalCostFor(TENANT));
  const metrics = new MetricsBoard();
  const messages = new MapMessageSource();

  await tasks.ensureTenant(TENANT, 'pilot');

  const me = await (await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`)).json();
  if (!me.ok) {
    console.log('runner_aborted=telegram_token_invalid');
    return;
  }
  const botId = String(me.result.id);
  console.log('runner_bot=COMMUNITY_WIZARD_BOT live_polling=yes auto_map=' + AUTO_MAP);

  const transport =
    env.TELEGRAM_SEND_LIVE === '1'
      ? new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN)
      : new MockTelegramAdapter();
  console.log('runner_transport=' + (env.TELEGRAM_SEND_LIVE === '1' ? 'live_telegram' : 'mock_no_sends'));
  const memApprovals = new ApprovalStore();
  const memAudit = new AuditLog();
  const sender = new SafeSender(transport, approvals, audit, switches, { switches, budgets, limiter });
  void memApprovals;
  void memAudit;

  let classifier = new MockClassificationProvider();
  const classifierFallback = new MockClassificationProvider();
  let drafter = new MockDraftProvider();
  try {
    const router = createRouterFromEnv(env, usage);
    if (router) {
      classifier = router.classifier;
      drafter = router.drafter;
      console.log('runner_brain=free_router');
    } else {
      console.log('runner_brain=mock (MODEL_ROUTER=off)');
    }
  } catch (e) {
    console.log('runner_brain=mock (router_unavailable=' + e.message + ')');
  }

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
    classifier,
    classifierFallback,
    drafter,
    messages,
    metrics,
    settings: {
      autoReplyEnabled: env.AUTO_REPLY === '1',
      responseStyle: 'clear and helpful',
      processorRole: 'owner',
      processorId: 'runner',
    },
  };

  // Operations API for the dashboard (same routes, Neon-backed).
  const { serve } = require('@hono/node-server');
  const app = new Hono();
  app.route('/api', createApi({ store: tasks, playbooks, approvals, audit, usage, switches, members }));
  app.get('/health', (c) =>
    c.json({
      ok: true,
      app: 'wizard-ops',
      mode: 'live-neon',
      transport: env.TELEGRAM_SEND_LIVE === '1' ? 'live' : 'mock',
    })
  );
  serve({ fetch: app.fetch, port: Number(env.PORT || 8787) });
  console.log('runner_api=http://127.0.0.1:' + (env.PORT || 8787));

  let offset = 0;
  async function pollOnce() {
    let updates = [];
    try {
      const r = await fetch(
        `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getUpdates?offset=${offset}&timeout=25`
      );
      const j = await r.json();
      if (!j.ok) {
        console.log('poll_telegram_error=' + JSON.stringify(j).slice(0, 200));
        return;
      }
      updates = j.result || [];
    } catch (e) {
      console.log('poll_transport_error=' + e.message);
      return;
    }
    for (const u of updates) {
      offset = Math.max(offset, u.update_id + 1);
      try {
        const chatId = u.message ? String(u.message.chat.id) : null;
        if (chatId && AUTO_MAP) {
          const existing = await tasks.resolveTenant(botId, chatId);
          if (!existing) {
            await tasks.addConnection({ tenantId: TENANT, botId, chatId, status: 'active' });
            console.log('auto_mapped_chat tenant=pilot (set LOCAL_SINGLE_TENANT=0 to disable)');
          }
        }
        const outcome = await intakeUpdate(u, { store: tasks, queue, sink, botId, now: () => Date.now() });
        if (outcome.accepted && outcome.taskId) {
          const text =
            u.message && (u.message.text || u.message.caption)
              ? String(u.message.text || u.message.caption).slice(0, 4000)
              : '';
          messages.set(outcome.taskId, { text, chatId: chatId || 'unknown', updateId: u.update_id });
          const res = await processTask(outcome.taskId, 'runner-1', ctx);
          console.log('task_done state=' + (res.done ? res.state : res.reason));
        } else if (outcome.accepted) {
          console.log('update_ignored_or_duplicate');
        } else {
          console.log('intake_not_accepted=' + outcome.error);
        }
      } catch (e) {
        console.log('task_error=' + e.message);
      }
    }
  }

  async function watchApprovals() {
    try {
      const pending = await approvals.pendingForTenant(TENANT);
      for (const a of pending) {
        if (a.status !== 'approved') continue;
        if (a.action === 'reply_approved_faq') {
          const args = a.proposedArgs;
          try {
            await approvals.consumeForExecution({
              tenantId: TENANT,
              approvalId: a.id,
              taskId: a.taskId,
              action: a.action,
              actualArgs: args,
            });
            await sender.sendOnce({
              intentKey: 'approval:' + a.id,
              tenantId: TENANT,
              taskId: a.taskId,
              action: 'reply_approved_faq',
              request: { chatId: String(args.chatId), text: String(args.text) },
              requesterRole: 'owner',
              requesterId: String(a.approvedBy || 'manager'),
              approvalId: a.id,
              approvalArgs: args,
            });
            const t = await tasks.getTask(a.taskId);
            if (t && (t.state === 'needs_approval' || t.state === 'processing')) {
              try {
                await tasks.transitionTask(a.taskId, 'completed');
              } catch {
                /* race safe */
              }
            }
            console.log('approval_sent task=completed');
          } catch (e) {
            console.log('approval_send_skipped=' + e.message);
          }
        } else if (a.action === 'publish_playbook_change') {
          try {
            const args = a.proposedArgs;
            await approvals.consumeForExecution({
              tenantId: TENANT,
              approvalId: a.id,
              taskId: a.taskId,
              action: a.action,
              actualArgs: args,
            });
            if (args.entryId) {
              await playbooks.edit(TENANT, String(args.entryId), String(a.approvedBy || 'manager'), {
                title: args.title,
                content: args.content,
              });
              await playbooks.approve(TENANT, String(args.entryId), String(a.approvedBy || 'manager'));
            } else {
              const created = await playbooks.create({
                tenantId: TENANT,
                title: String(args.title || 'Untitled'),
                content: String(args.content || ''),
                createdBy: String(a.approvedBy || 'manager'),
              });
              await playbooks.approve(TENANT, created.id, String(a.approvedBy || 'manager'));
            }
            console.log('playbook_change_applied');
          } catch (e) {
            console.log('playbook_apply_skipped=' + e.message);
          }
        }
      }
    } catch (e) {
      console.log('approval_watch_error=' + e.message);
    }
  }

  async function sweep() {
    try {
      const received = await tasks.listByState('received');
      for (const t of received) {
        try {
          await tasks.transitionTask(t.id, 'queued');
        } catch {
          /* already moved */
        }
      }
      const r = await tasks.sweep();
      if (r.requeued || r.leaseReleased) console.log('sweep=' + JSON.stringify(r));
    } catch (e) {
      console.log('sweep_error=' + e.message);
    }
  }

  setInterval(() => {
    pollOnce().catch((e) => console.log('poll_error=' + e.message));
  }, 2000);
  setInterval(() => {
    watchApprovals().catch((e) => console.log('watch_error=' + e.message));
  }, 10000);
  setInterval(() => {
    sweep().catch((e) => console.log('sweep_error=' + e.message));
  }, 30000);
  pollOnce().catch((e) => console.log('poll_error=' + e.message));
}

main().catch((e) => {
  console.log('runner_fatal=' + e.message);
  process.exitCode = 1;
});
