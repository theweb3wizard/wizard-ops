import { Hono } from 'hono';
import { neon } from '@neondatabase/serverless';
import { TelegramUpdateSchema } from '../../../packages/validation/src/schemas.js';
import { loadConfig } from '../../../packages/config/src/config.js';
import { InMemoryStore } from '../../../packages/db/src/store.js';
import { PgTaskStore, PgPlaybooks, PgApprovals, PgAudit, PgUsage } from '../../../packages/db/src/pg.js';
import { InMemoryQueue, type QueueMessage } from '../../../packages/queue/src/queue.js';
import { createMemorySink } from '../../../packages/observability/src/events.js';
import { intakeUpdate } from '../../../packages/workflows/src/intake.js';
import {
  processTask,
  MapMessageSource,
  type ProcessorCtx,
} from '../../../packages/workflows/src/processor.js';
import { watchApprovals, sweepTasks } from '../../../packages/workflows/src/watcher.js';
import { createApi } from './api.js';
import { PlaybookStore } from '../../../packages/knowledge/src/playbook.js';
import { ApprovalStore } from '../../../packages/policy/src/approvals.js';
import { AuditLog } from '../../../packages/observability/src/audit.js';
import { UsageLedger } from '../../../packages/observability/src/usage.js';
import { MetricsBoard } from '../../../packages/observability/src/metrics.js';
import { SwitchState } from '../../../packages/policy/src/switches.js';
import { MembershipStore } from '../../../packages/policy/src/memberships.js';
import { BudgetLedger } from '../../../packages/policy/src/budget.js';
import { RateLimiter } from '../../../packages/policy/src/rateLimit.js';
import { MockClassificationProvider, MockDraftProvider } from '../../../packages/models/src/providers.js';
import { createRouterFromEnv } from '../../../packages/models/src/router.js';
import { LiveTelegramAdapter } from '../../../packages/telegram/src/adapter.js';
import { SafeSender } from '../../../packages/telegram/src/sender.js';

type Env = {
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_BOT_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  MOCK_AI?: string;
  MODEL_ROUTER?: string;
  GROQ_API_KEY?: string;
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  ROUTER_CLASSIFY_CHAIN?: string;
  ROUTER_DRAFT_CHAIN?: string;
  ROUTER_ALLOW_AUTO_ROUTER?: string;
  ROUTER_MAX_ATTEMPTS_PER_CALL?: string;
  APP_ENV?: string;
  OPENAI_API_KEY?: string;
  DATABASE_URL?: string;
  LOG_LEVEL?: string;
  GLOBAL_DAILY_AI_BUDGET_USD?: string;
  DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD?: string;
  MAX_MODEL_CALLS_PER_TASK?: string;
  MAX_OUTPUT_TOKENS?: string;
  TASK_QUEUE?: Queue<QueueMessage>;
};

const app = new Hono<{ Bindings: Env }>();

// Local/test stand-ins. Cloudflare requests with a DATABASE_URL binding use Neon instead.
const store = new InMemoryStore();
const queue = new InMemoryQueue();
const sink = createMemorySink();
const playbooks = new PlaybookStore();
const approvals = new ApprovalStore();
const audit = new AuditLog();
const usage = new UsageLedger();
const switches = new SwitchState();
const members = new MembershipStore();

app.route('/api', createApi({ store, playbooks, approvals, audit, usage, switches, members }));

export const __phase1 = { store, queue, sink };

function getConfig(c: { env: Env }) {
  // Fail closed: misconfigured env never processes events or side effects.
  return loadConfig({
    APP_ENV: c.env.APP_ENV,
    MOCK_AI: c.env.MOCK_AI,
    TELEGRAM_BOT_ID: c.env.TELEGRAM_BOT_ID,
    TELEGRAM_WEBHOOK_SECRET: c.env.TELEGRAM_WEBHOOK_SECRET,
    OPENAI_API_KEY: c.env.OPENAI_API_KEY,
    DATABASE_URL: c.env.DATABASE_URL,
    LOG_LEVEL: c.env.LOG_LEVEL,
    GLOBAL_DAILY_AI_BUDGET_USD: c.env.GLOBAL_DAILY_AI_BUDGET_USD,
    DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD: c.env.DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD,
    MAX_MODEL_CALLS_PER_TASK: c.env.MAX_MODEL_CALLS_PER_TASK,
    MAX_OUTPUT_TOKENS: c.env.MAX_OUTPUT_TOKENS,
  });
}

function liveStores(env: Env) {
  const sql = neon(env.DATABASE_URL as string);
  return {
    store: new PgTaskStore(sql),
    playbooks: new PgPlaybooks(sql),
    approvals: new PgApprovals(sql),
    audit: new PgAudit(sql),
    usage: new PgUsage(sql),
  };
}

function buildCtx(
  env: Env,
  deps: ReturnType<typeof liveStores>,
  transport: LiveTelegramAdapter
): ProcessorCtx {
  const sw = new SwitchState();
  const budgets = new BudgetLedger(
    Number(env.DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD ?? 5),
    Number(env.GLOBAL_DAILY_AI_BUDGET_USD ?? 2)
  );
  const limiter = new RateLimiter(100);
  const sender = new SafeSender(transport, deps.approvals, deps.audit, sw, {
    switches: sw,
    budgets,
    limiter,
  });
  let classifier: ProcessorCtx['classifier'] = new MockClassificationProvider();
  const classifierFallback = new MockClassificationProvider();
  let drafter: ProcessorCtx['drafter'] = new MockDraftProvider();
  try {
    const router = createRouterFromEnv(
      {
        MODEL_ROUTER: env.MODEL_ROUTER,
        GROQ_API_KEY: env.GROQ_API_KEY,
        GEMINI_API_KEY: env.GEMINI_API_KEY,
        OPENROUTER_API_KEY: env.OPENROUTER_API_KEY,
        ROUTER_CLASSIFY_CHAIN: env.ROUTER_CLASSIFY_CHAIN,
        ROUTER_DRAFT_CHAIN: env.ROUTER_DRAFT_CHAIN,
        ROUTER_ALLOW_AUTO_ROUTER: env.ROUTER_ALLOW_AUTO_ROUTER,
        ROUTER_MAX_ATTEMPTS_PER_CALL: env.ROUTER_MAX_ATTEMPTS_PER_CALL,
      },
      deps.usage
    );
    if (router) {
      classifier = router.classifier;
      drafter = router.drafter;
    }
  } catch {
    // Router misconfigured: deterministic mock floor stays in place.
  }
  return {
    store: deps.store,
    playbooks: deps.playbooks,
    approvals: deps.approvals,
    audit: deps.audit,
    usage: deps.usage,
    budgets,
    switches: sw,
    guardDeps: { switches: sw, budgets, limiter },
    limiter,
    sender,
    classifier,
    classifierFallback,
    drafter,
    messages: new MapMessageSource(),
    metrics: new MetricsBoard(),
    settings: {
      autoReplyEnabled: false,
      responseStyle: 'clear and helpful',
      processorRole: 'owner',
      processorId: 'cf-worker',
    },
  };
}

app.get('/health', (c) => {
  try {
    const cfg = getConfig(c);
    return c.json({
      ok: true,
      app: 'wizard-ops',
      mode: cfg.MOCK_AI ? 'mock' : 'live',
      env: cfg.APP_ENV,
      db: c.env.DATABASE_URL ? 'neon' : 'memory',
    });
  } catch {
    // Do not leak config details; signal misconfiguration without side effects.
    return c.json({ ok: false, error: 'misconfigured' }, 503);
  }
});

app.post('/webhooks/telegram', async (c) => {
  let cfg;
  try {
    cfg = getConfig(c);
  } catch {
    return c.json({ ok: false, error: 'misconfigured' }, 503);
  }

  const expected = c.env.TELEGRAM_WEBHOOK_SECRET;
  const supplied = c.req.header('X-Telegram-Bot-Api-Secret-Token');

  if (!expected || !supplied || supplied !== expected) {
    return c.json({ ok: false, error: 'unauthorized_webhook' }, 401);
  }

  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return c.json({ ok: false, error: 'invalid_json' }, 400);
  }

  const parsed = TelegramUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ ok: false, error: 'invalid_update' }, 400);
  }

  // Durable intake: Neon-backed when DATABASE_URL is bound, memory otherwise.
  // Publishes to the Cloudflare Queue when bound; outbox recovery inside.
  // Do not send a message or take moderation action from this webhook handler.
  if (c.env.DATABASE_URL) {
    const deps = liveStores(c.env);
    const outcome = await intakeUpdate(raw, {
      store: deps.store,
      queue: new CfQueue(c.env),
      sink,
      botId: cfg.TELEGRAM_BOT_ID,
    });
    if (!outcome.accepted) {
      // DB unavailable: not durably accepted; Telegram will retry.
      return c.json({ ok: false, error: outcome.error }, 503);
    }
    if (outcome.taskId) {
      return c.json({ ok: true, taskId: outcome.taskId, duplicate: outcome.duplicate });
    }
    return c.json({ ok: true, ignored: true, duplicate: outcome.duplicate });
  }

  const outcome = await intakeUpdate(raw, { store, queue, sink, botId: cfg.TELEGRAM_BOT_ID });
  if (!outcome.accepted) {
    return c.json({ ok: false, error: outcome.error }, 503);
  }
  if (outcome.taskId) {
    return c.json({ ok: true, taskId: outcome.taskId, duplicate: outcome.duplicate });
  }
  return c.json({ ok: true, ignored: true, duplicate: outcome.duplicate });
});

class CfQueue {
  constructor(private env: Env) {}
  async publish(msg: QueueMessage): Promise<void> {
    if (!this.env.TASK_QUEUE) throw new Error('queue_unavailable');
    await this.env.TASK_QUEUE.send(msg);
  }
}

async function processOne(env: Env, msg: QueueMessage): Promise<void> {
  if (!env.DATABASE_URL || !env.TELEGRAM_BOT_TOKEN) throw new Error('cf_misconfigured');
  const deps = liveStores(env);
  const transport = new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN);
  const ctx = buildCtx(env, deps, transport);
  if (msg.text && msg.chatId && msg.updateId !== undefined) {
    (ctx.messages as MapMessageSource).set(msg.taskId, {
      text: msg.text,
      chatId: msg.chatId,
      updateId: msg.updateId,
    });
  }
  await processTask(msg.taskId, 'cf-queue', ctx);
}

// Cloudflare Queue consumer (at-least-once; idempotency keys make redelivery safe).
async function queueHandler(batch: MessageBatch<QueueMessage>, env: Env): Promise<void> {
  for (const m of batch.messages) {
    try {
      await processOne(env, m.body);
      m.ack();
    } catch {
      m.retry();
    }
  }
}

// Cloudflare cron: approved-action execution + lease/retry sweep.
async function scheduledHandler(env: Env): Promise<void> {
  if (!env.DATABASE_URL || !env.TELEGRAM_BOT_TOKEN) return;
  const deps = liveStores(env);
  const transport = new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN);
  const sw = new SwitchState();
  const budgets = new BudgetLedger(5, 2);
  const limiter = new RateLimiter(100);
  const sender = new SafeSender(transport, deps.approvals, deps.audit, sw, {
    switches: sw,
    budgets,
    limiter,
  });
  await watchApprovals({ tasks: deps.store, approvals: deps.approvals, playbooks: deps.playbooks, sender });
  await sweepTasks(deps.store);
}

const workerApp = Object.assign(app, {
  queue: queueHandler,
  scheduled: (_event: ScheduledEvent, env: Env) => scheduledHandler(env),
});

export default workerApp;
