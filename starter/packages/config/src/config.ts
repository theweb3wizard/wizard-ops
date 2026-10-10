import { z } from 'zod';

const BoolFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((v) => {
    if (typeof v === 'boolean') return v;
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
    return s as unknown as boolean;
  })
  .pipe(z.boolean());

const NumFromEnv = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : Number(v)))
  .pipe(z.number());

export const AppConfigSchema = z.object({
  APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
  MOCK_AI: BoolFromEnv.default(true),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  TELEGRAM_BOT_TOKEN: z.string().min(1).optional(),
  TELEGRAM_BOT_ID: z.string().min(1).default('local-bot'),
  TELEGRAM_WEBHOOK_SECRET: z.string().min(8).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_DRAFT_MODEL: z.string().min(1).default('gpt-6-luna'),
  OPENAI_DECISIONS_ENABLED: BoolFromEnv.default(false),
  MODEL_ROUTER: z.enum(['off', 'openrouter', 'multi']).default('off'),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  DATABASE_URL: z.string().min(1).optional(),
  GLOBAL_DAILY_AI_BUDGET_USD: NumFromEnv.default(2),
  DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD: NumFromEnv.default(5),
  MAX_MODEL_CALLS_PER_TASK: NumFromEnv.default(2),
  MAX_OUTPUT_TOKENS: NumFromEnv.default(350),
  APP_BASE_URL: z.string().min(1).optional(),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

function fail(message: string): never {
  throw new Error(`[config] ${message}`);
}

/**
 * Validate raw env (process.env or Worker bindings) and fail closed.
 * - Live mode (MOCK_AI=false) requires OPENAI_API_KEY and DATABASE_URL.
 * - staging/production require TELEGRAM_WEBHOOK_SECRET and DATABASE_URL.
 * - Budgets and caps must be within safe bounds.
 * Never logs secret values.
 */
export function loadConfig(raw: Record<string, string | undefined>): AppConfig {
  const parsed = AppConfigSchema.safeParse(raw);
  if (!parsed.success) {
    fail(
      `invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`
    );
  }
  const cfg = parsed.data;

  if (cfg.GLOBAL_DAILY_AI_BUDGET_USD < 0 || cfg.DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD < 0) {
    fail('budgets must be >= 0');
  }
  if (
    !Number.isInteger(cfg.MAX_MODEL_CALLS_PER_TASK) ||
    cfg.MAX_MODEL_CALLS_PER_TASK < 1 ||
    cfg.MAX_MODEL_CALLS_PER_TASK > 5
  ) {
    fail('MAX_MODEL_CALLS_PER_TASK must be an integer in [1,5]');
  }
  if (!Number.isInteger(cfg.MAX_OUTPUT_TOKENS) || cfg.MAX_OUTPUT_TOKENS < 1 || cfg.MAX_OUTPUT_TOKENS > 2000) {
    fail('MAX_OUTPUT_TOKENS must be an integer in [1,2000]');
  }

  if (cfg.MOCK_AI === false) {
    if (cfg.MODEL_ROUTER !== 'off') {
      if (!cfg.OPENROUTER_API_KEY && !cfg.GROQ_API_KEY && !cfg.GEMINI_API_KEY) {
        fail(
          'A provider key (OPENROUTER_API_KEY, GROQ_API_KEY, or GEMINI_API_KEY) is required when MODEL_ROUTER is enabled'
        );
      }
    } else {
      if (!cfg.OPENAI_API_KEY) fail('OPENAI_API_KEY is required when MOCK_AI=false (live mode)');
    }
    if (!cfg.DATABASE_URL) fail('DATABASE_URL is required when MOCK_AI=false (live mode)');
  }

  if (cfg.APP_ENV === 'staging' || cfg.APP_ENV === 'production') {
    if (!cfg.TELEGRAM_WEBHOOK_SECRET) fail(`TELEGRAM_WEBHOOK_SECRET is required in ${cfg.APP_ENV}`);
    if (!cfg.DATABASE_URL) fail(`DATABASE_URL is required in ${cfg.APP_ENV}`);
  }

  return cfg;
}

export function isMockMode(cfg: AppConfig): boolean {
  return cfg.MOCK_AI === true;
}
