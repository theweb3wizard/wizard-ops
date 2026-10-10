import { Hono } from 'hono';
import { TelegramUpdateSchema } from '../../../packages/validation/src/schemas.js';
import { loadConfig } from '../../../packages/config/src/config.js';
import { InMemoryStore } from '../../../packages/db/src/store.js';
import { InMemoryQueue } from '../../../packages/queue/src/queue.js';
import { createMemorySink } from '../../../packages/observability/src/events.js';
import { intakeUpdate } from '../../../packages/workflows/src/intake.js';
import { createApi } from './api.js';
import { PlaybookStore } from '../../../packages/knowledge/src/playbook.js';
import { ApprovalStore } from '../../../packages/policy/src/approvals.js';
import { AuditLog } from '../../../packages/observability/src/audit.js';
import { UsageLedger } from '../../../packages/observability/src/usage.js';
import { SwitchState } from '../../../packages/policy/src/switches.js';
import { MembershipStore } from '../../../packages/policy/src/memberships.js';

type Env = {
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_BOT_ID?: string;
  MOCK_AI?: string;
  APP_ENV?: string;
  OPENAI_API_KEY?: string;
  DATABASE_URL?: string;
  LOG_LEVEL?: string;
  GLOBAL_DAILY_AI_BUDGET_USD?: string;
  DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD?: string;
  MAX_MODEL_CALLS_PER_TASK?: string;
  MAX_OUTPUT_TOKENS?: string;
};

const app = new Hono<{ Bindings: Env }>();

// Phase 1 durable intake (local stand-ins). Production (Phase 8) replaces these
// with Neon PostgreSQL + Cloudflare Queues behind the same interfaces.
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

app.get('/health', (c) => {
  try {
    const cfg = getConfig(c);
    return c.json({ ok: true, app: 'wizard-ops', mode: cfg.MOCK_AI ? 'mock' : 'live', env: cfg.APP_ENV });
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

  // Durable intake: dedupe + task + queue (outbox recovery inside).
  // Do not send a message or take moderation action from this webhook handler.
  const outcome = await intakeUpdate(raw, { store, queue, sink, botId: cfg.TELEGRAM_BOT_ID });
  if (!outcome.accepted) {
    // DB unavailable: not durably accepted; Telegram will retry.
    return c.json({ ok: false, error: outcome.error }, 503);
  }
  if (outcome.taskId) {
    return c.json({ ok: true, taskId: outcome.taskId, duplicate: outcome.duplicate });
  }
  return c.json({ ok: true, ignored: true, duplicate: outcome.duplicate });
});

export default app;
