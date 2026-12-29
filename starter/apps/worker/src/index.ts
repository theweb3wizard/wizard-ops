import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { neon } from '@neondatabase/serverless';
import { TelegramUpdateSchema } from '../../../packages/validation/src/schemas.js';
import { loadConfig } from '../../../packages/config/src/config.js';
import { InMemoryStore } from '../../../packages/db/src/store.js';
import {
  PgTaskStore,
  PgPlaybooks,
  PgApprovals,
  PgAudit,
  PgUsage,
  PgAssuranceControls,
} from '../../../packages/db/src/pg.js';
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
import { revalidateOfficialAnswer } from '../../../packages/knowledge/src/assurance.js';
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
  ASSETS?: Fetcher;
  ACCESS_ISSUER?: string;
  ACCESS_AUDIENCE?: string;
  ACCESS_SUBJECT_BINDINGS?: string;
  CONSOLE_ORIGIN?: string;
  ASSURANCE_ENABLE_TELEGRAM?: string;
  ASSURANCE_GLOBAL_HOLD?: string;
  ASSURANCE_PRIVACY_NOTICE_PUBLISHED?: string;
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

const localApi = createApi({ store, playbooks, approvals, audit, usage, switches, members });
app.all('/api/*', async (c) => {
  const env = c.env;
  if (!env.DATABASE_URL)
    return localApi.fetch(
      new Request(new URL(c.req.url).origin + c.req.path.substring(4) + new URL(c.req.url).search, c.req.raw),
      env
    );
  if (env.APP_ENV === 'development' || !env.APP_ENV)
    return c.json({ ok: false, error: 'misconfigured' }, 503);
  const db = liveStores(env);
  const api = createApi({ ...db, members, switches, persistentControls: db.controls });
  return api.fetch(
    new Request(new URL(c.req.url).origin + c.req.path.substring(4) + new URL(c.req.url).search, c.req.raw),
    env
  );
});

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
    controls: new PgAssuranceControls(sql, env.ASSURANCE_GLOBAL_HOLD !== 'false'),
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
  const classifier = new MockClassificationProvider();
  const classifierFallback = new MockClassificationProvider();
  const drafter = new MockDraftProvider();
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
      assuranceOnly: true,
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

app.use('/webhooks/telegram', bodyLimit({ maxSize: 32 * 1024 }));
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
    if (c.env.ASSURANCE_ENABLE_TELEGRAM !== 'true' || c.env.ASSURANCE_PRIVACY_NOTICE_PUBLISHED !== 'true')
      return c.json({ ok: true, ignored: true, reason: 'supervised_beta_disabled' });
    const deps = liveStores(c.env);
    if (deps.controls.globalHold()) return c.json({ ok: true, ignored: true, reason: 'global_hold' });
    const outcome = await intakeUpdate(raw, {
      store: deps.store,
      queue: new CfQueue(c.env),
      sink,
      botId: cfg.TELEGRAM_BOT_ID,
      consentRequired: true,
      acceptTenant: async (tenantId) => !(await deps.controls.paused(tenantId)),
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
  if (env.ASSURANCE_ENABLE_TELEGRAM !== 'true' || env.ASSURANCE_PRIVACY_NOTICE_PUBLISHED !== 'true') return;
  const deps = liveStores(env);
  const transport = new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN);
  const ctx = buildCtx(env, deps, transport);
  const task = await deps.store.getTaskScoped(msg.tenantId, msg.taskId);
  if (!task) return;
  if (deps.controls.globalHold() || (await deps.controls.paused(msg.tenantId))) {
    if (task.state === 'queued')
      await deps.store.transitionTask(task.id, 'ignored', Date.now(), 'assurance:paused');
    return;
  }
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
  if (
    !env.DATABASE_URL ||
    !env.TELEGRAM_BOT_TOKEN ||
    env.ASSURANCE_ENABLE_TELEGRAM !== 'true' ||
    env.ASSURANCE_PRIVACY_NOTICE_PUBLISHED !== 'true'
  )
    return;
  const deps = liveStores(env);
  const transport = new LiveTelegramAdapter(env.TELEGRAM_BOT_TOKEN);
  const sw = new SwitchState();
  const budgets = new BudgetLedger(5, 2);
  const limiter = new RateLimiter(100);
  const sender = new SafeSender(
    transport,
    deps.approvals,
    deps.audit,
    sw,
    {
      switches: sw,
      budgets,
      limiter,
    },
    async (tenantId, request, approvalArgs) => {
      if (
        !revalidateOfficialAnswer(
          { text: request.text, evidence: approvalArgs?.evidence },
          await deps.playbooks.allForTenant(tenantId),
          tenantId
        )
      )
        throw new Error('assurance:source_changed');
      if (deps.controls.globalHold() || (await deps.controls.paused(tenantId)))
        throw new Error('assurance_on_hold');
    }
  );
  await watchApprovals({
    tasks: deps.store,
    approvals: deps.approvals,
    playbooks: deps.playbooks,
    sender,
    assuranceOnly: true,
    canExecute: async (tenantId) => !deps.controls.globalHold() && !(await deps.controls.paused(tenantId)),
  });
  await sweepTasks(deps.store);
}

// The staging dashboard bundle is static (no credentials); API requests still
// require validated Access assertions on the same origin. Disable public indexation.
app.get('/', async (c) => {
  if (!c.env.ASSETS) return c.notFound();
  const response = await c.env.ASSETS.fetch(c.req.raw);
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
});
app.get('/assets/*', (c) => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.notFound()));

const workerApp = Object.assign(app, {
  queue: queueHandler,
  scheduled: (_event: ScheduledEvent, env: Env) => scheduledHandler(env),
});

export default workerApp;
