import { z } from 'zod';
import type { UsagePort } from '../../db/src/ports.js';
import {
  ClassificationSchema,
  type ClassificationProvider,
  type ClassificationResult,
  type ClassifyInput,
  type DraftInput,
  type DraftProvider,
  type DraftResult,
} from './providers.js';
import { DraftResultSchema } from '../../validation/src/schemas.js';
import { ProviderError } from './providers.js';

/**
 * Free-model auto-router (MODEL_ROUTER=multi|openrouter).
 * Implements the EXISTING provider interfaces, so the bounded pipeline works unchanged:
 * rotation across entries happens INSIDE one provider call (one pipeline call).
 * Order: explicit `provider:model` prefix wins, else free-suffixed goes to
 * openrouter, gemini-prefixed to gemini, gpt-oss / qwen3 / llama to groq,
 * default to openrouter.
 */

export type RouterProviderId = 'groq' | 'gemini' | 'openrouter';

const BASE_URLS: Record<RouterProviderId, string> = {
  groq: 'https://api.groq.com/openai/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  openrouter: 'https://openrouter.ai/api/v1',
};

export const RouterConfigSchema = z.object({
  MODEL_ROUTER: z.enum(['off', 'openrouter', 'multi']).default('off'),
  OPENROUTER_API_KEY: z.string().min(1).optional(),
  GROQ_API_KEY: z.string().min(1).optional(),
  GEMINI_API_KEY: z.string().min(1).optional(),
  OPENROUTER_SITE_URL: z.string().optional(),
  OPENROUTER_APP_TITLE: z.string().default('Wizard Ops'),
  ROUTER_CLASSIFY_CHAIN: z
    .string()
    .default('openai/gpt-oss-20b,gemini:models/gemini-flash-lite-latest,liquid/lfm-2.5-2.6b:free'),
  ROUTER_DRAFT_CHAIN: z
    .string()
    .default('gemini:models/gemini-flash-lite-latest,groq:qwen/qwen3.8-27b,qwen/qwen3.8-27b:free'),
  ROUTER_ALLOW_AUTO_ROUTER: z.string().default('true'),
  ROUTER_TIMEOUT_CLASSIFY_MS: z.coerce.number().default(6000),
  ROUTER_TIMEOUT_DRAFT_MS: z.coerce.number().default(10000),
  ROUTER_MAX_ATTEMPTS_PER_CALL: z.coerce.number().default(3),
  ROUTER_COOLDOWN_MS: z.coerce.number().default(300000),
  ROUTER_CACHE_TTL_CLASSIFY_S: z.coerce.number().default(600),
  ROUTER_CACHE_TTL_DRAFT_S: z.coerce.number().default(120),
  ROUTER_QUOTA_OPENROUTER_DAY: z.coerce.number().default(50),
  ROUTER_QUOTA_GROQ_DAY: z.coerce.number().default(1000),
  ROUTER_QUOTA_GEMINI_DAY: z.coerce.number().default(1500),
});

export type RouterConfig = z.infer<typeof RouterConfigSchema>;

export interface ChainEntry {
  provider: RouterProviderId;
  model: string;
}

export function parseChain(raw: string): ChainEntry[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .map((s) => {
      const prefixed = s.match(/^(groq|gemini|openrouter):(.+)$/);
      if (prefixed) return { provider: prefixed[1] as RouterProviderId, model: prefixed[2] };
      const bare = s.startsWith('models/') ? s.slice('models/'.length) : s;
      if (s.endsWith(':free') || s.startsWith('openrouter/')) return { provider: 'openrouter', model: s };
      if (bare.startsWith('gemini-')) return { provider: 'gemini', model: s };
      if (/^(openai\/gpt-oss|qwen\/|llama-|meta-llama\/)/.test(bare)) return { provider: 'groq', model: s };
      return { provider: 'openrouter', model: s };
    });
}

interface Health {
  total: number;
  failures: number;
  consecFails: number;
  cooldownUntil: number;
  latencyEwma: number;
}

export class HealthTracker {
  private map = new Map<string, Health>();
  private key(e: ChainEntry): string {
    return `${e.provider}:${e.model}`;
  }
  eligible(entries: ChainEntry[], now: number): ChainEntry[] {
    return entries.filter((e) => {
      const h = this.map.get(this.key(e));
      return !h || h.cooldownUntil <= now;
    });
  }
  record(entry: ChainEntry, ok: boolean, latencyMs: number, cooldownMs: number, now: number): void {
    const k = this.key(entry);
    const h = this.map.get(k) ?? {
      total: 0,
      failures: 0,
      consecFails: 0,
      cooldownUntil: 0,
      latencyEwma: latencyMs,
    };
    h.total += 1;
    h.latencyEwma = h.latencyEwma * 0.8 + latencyMs * 0.2;
    if (ok) {
      h.consecFails = 0;
    } else {
      h.failures += 1;
      h.consecFails += 1;
      if (h.consecFails >= 3) h.cooldownUntil = now + cooldownMs;
    }
    this.map.set(k, h);
  }
  /** For tests/ops: models currently cooling down. */
  coolingDown(now: number): string[] {
    return [...this.map.entries()].filter(([, h]) => h.cooldownUntil > now).map(([k]) => k);
  }
}

export class QuotaLedger {
  private used = new Map<string, { day: string; count: number }>();
  constructor(private limits: Record<string, number>) {}
  private dayOf(now: number): string {
    return new Date(now).toISOString().slice(0, 10);
  }
  reserve(provider: string, now: number): void {
    const day = this.dayOf(now);
    const rec = this.used.get(provider);
    const count = rec && rec.day === day ? rec.count : 0;
    const limit = this.limits[provider] ?? 0;
    if (count + 1 > limit) throw new ProviderError(`quota_exhausted:${provider}`, 'over_budget', false);
    this.used.set(provider, { day, count: count + 1 });
  }
}

export class ResponseCache {
  private map = new Map<string, { value: unknown; expiresAt: number }>();
  hits = 0;
  misses = 0;
  get<T>(key: string, now: number): T | null {
    const r = this.map.get(key);
    if (!r || r.expiresAt <= now) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    return r.value as T;
  }
  set(key: string, value: unknown, ttlMs: number, now: number): void {
    this.map.set(key, { value, expiresAt: now + ttlMs });
  }
}

export function hashKey(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export type FetchImpl = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }
) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

const defaultFetch: FetchImpl = (url, init) =>
  fetch(url, init).then((r) => ({
    status: r.status,
    headers: { get: (n: string) => r.headers.get(n) },
    json: () => r.json() as Promise<unknown>,
  }));

export interface RouterShared {
  config: RouterConfig;
  keys: Record<RouterProviderId, string | undefined>;
  health: HealthTracker;
  quota: QuotaLedger;
  cache: ResponseCache;
  usage: UsagePort;
  fetchImpl: FetchImpl;
}

interface AttemptResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

async function chatJsonOnce(
  entry: ChainEntry,
  shared: RouterShared,
  system: string,
  user: string,
  timeoutMs: number,
  tenantId: string,
  taskId: string,
  callType: 'classification' | 'draft',
  modelVersion: string
): Promise<AttemptResult> {
  const key = shared.keys[entry.provider];
  if (!key) throw new ProviderError(`router_no_key:${entry.provider}`, 'unavailable', false);
  const now = Date.now();
  shared.quota.reserve(entry.provider, now);
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${key}`,
  };
  if (entry.provider === 'openrouter') {
    if (shared.config.OPENROUTER_SITE_URL) headers['HTTP-Referer'] = shared.config.OPENROUTER_SITE_URL;
    headers['X-Title'] = shared.config.OPENROUTER_APP_TITLE;
  }
  const body: Record<string, unknown> = {
    model: entry.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: 0,
    response_format: { type: 'json_object' },
  };
  if (entry.provider === 'openrouter') {
    body.provider = { data_collection: 'deny', allow_fallbacks: true, require_parameters: true };
  }
  try {
    const res = await shared.fetchImpl(`${BASE_URLS[entry.provider]}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const latency = Date.now() - started;
    if (res.status === 429) {
      shared.health.record(entry, false, latency, shared.config.ROUTER_COOLDOWN_MS, Date.now());
      await shared.usage.record({
        tenantId,
        taskId,
        provider: `router-${entry.provider}`,
        model: modelVersion,
        callType,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        latencyMs: latency,
      });
      throw new ProviderError(`router_rate_limited:${entry.model}`, 'rate_limited', true);
    }
    if (res.status < 200 || res.status >= 300) {
      shared.health.record(entry, false, latency, shared.config.ROUTER_COOLDOWN_MS, Date.now());
      await shared.usage.record({
        tenantId,
        taskId,
        provider: `router-${entry.provider}`,
        model: modelVersion,
        callType,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        latencyMs: latency,
      });
      throw new ProviderError(`router_http_${res.status}:${entry.model}`, 'unavailable', true);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? '';
    if (!text.trim()) throw new ProviderError(`router_empty:${entry.model}`, 'invalid_output', true);
    shared.health.record(entry, true, latency, shared.config.ROUTER_COOLDOWN_MS, Date.now());
    const inputTokens = data.usage?.prompt_tokens ?? 0;
    const outputTokens = data.usage?.completion_tokens ?? 0;
    await shared.usage.record({
      tenantId,
      taskId,
      provider: `router-${entry.provider}`,
      model: modelVersion,
      callType,
      inputTokens,
      outputTokens,
      estimatedCostUsd: 0,
      latencyMs: latency,
    });
    return { text, inputTokens, outputTokens };
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (e instanceof Error && e.name === 'AbortError')
      throw new ProviderError(`router_timeout:${entry.model}`, 'timeout', true);
    throw new ProviderError(`router_transport:${entry.model}`, 'unavailable', true);
  } finally {
    clearTimeout(timer);
  }
}

function extractJson(text: string): unknown {
  const clean = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim();
  const start = clean.search(/[{[]/);
  const end = Math.max(clean.lastIndexOf('}'), clean.lastIndexOf(']'));
  if (start === -1 || end === -1 || end <= start)
    throw new ProviderError('router_unparseable', 'invalid_output', true);
  return JSON.parse(clean.slice(start, end + 1)) as unknown;
}

async function runChain<T>(args: {
  entries: ChainEntry[];
  shared: RouterShared;
  system: string;
  user: string;
  timeoutMs: number;
  tenantId: string;
  taskId: string;
  callType: 'classification' | 'draft';
  parse: (raw: unknown, entry: ChainEntry) => T;
}): Promise<T> {
  const now = Date.now();
  const eligible = args.shared.health.eligible(args.entries, now);
  const tried: string[] = [];
  let lastError = 'none';
  const attempts = Math.min(args.shared.config.ROUTER_MAX_ATTEMPTS_PER_CALL, Math.max(eligible.length, 1));
  for (let i = 0; i < attempts; i++) {
    const entry = eligible[i % Math.max(eligible.length, 1)];
    if (!entry) break;
    tried.push(`${entry.provider}:${entry.model}`);
    try {
      const res = await chatJsonOnce(
        entry,
        args.shared,
        args.system,
        args.user,
        args.timeoutMs,
        args.tenantId,
        args.taskId,
        args.callType,
        entry.model
      );
      return args.parse(extractJson(res.text), entry);
    } catch (e) {
      lastError = e instanceof Error ? e.message : 'unknown';
      if (e instanceof ProviderError && e.kind === 'over_budget') throw e;
    }
  }
  throw new ProviderError(`router_exhausted:${tried.join('|')}:last:${lastError}`, 'unavailable', false);
}

const CLASSIFY_SYSTEM =
  'You are a message router. Reply with JSON only, no markdown fences: {"intent":"support|moderation_signal|announcement|general|unknown","urgency":"low|normal|high","shouldEscalate":boolean,"rationaleCode":"short_snake_code"}.';

export class RouterClassificationProvider implements ClassificationProvider {
  readonly name = 'router-classify';
  constructor(
    private entries: ChainEntry[],
    private shared: RouterShared
  ) {}
  async classify(input: ClassifyInput): Promise<ClassificationResult> {
    const taskId = input.taskId ?? 'classify';
    const cacheKey = `cls:${hashKey(`${input.messageText.slice(0, 4000)}|${input.ruleSummaries.slice(0, 10).join(';')}`)}`;
    const hit = this.shared.cache.get<ClassificationResult>(cacheKey, Date.now());
    if (hit) {
      await this.shared.usage.record({
        tenantId: input.tenantId,
        taskId,
        provider: 'cache',
        model: 'cache',
        callType: 'classification',
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        latencyMs: 0,
      });
      return hit;
    }
    const result = await runChain({
      entries: this.entries,
      shared: this.shared,
      system: CLASSIFY_SYSTEM,
      user: `Rules: ${input.ruleSummaries.slice(0, 10).join(' | ').slice(0, 1000)}\nMessage: ${input.messageText.slice(0, 4000)}`,
      timeoutMs: this.shared.config.ROUTER_TIMEOUT_CLASSIFY_MS,
      tenantId: input.tenantId,
      taskId,
      callType: 'classification',
      parse: (raw, entry) =>
        ClassificationSchema.parse({ ...(raw as Record<string, unknown>), modelVersion: entry.model }),
    });
    this.shared.cache.set(
      cacheKey,
      result,
      this.shared.config.ROUTER_CACHE_TTL_CLASSIFY_S * 1000,
      Date.now()
    );
    return result;
  }
}

export class RouterDraftProvider implements DraftProvider {
  readonly name = 'router-draft';
  readonly modelId = 'router-chain';
  constructor(
    private entries: ChainEntry[],
    private shared: RouterShared
  ) {}
  async draft(input: DraftInput): Promise<DraftResult> {
    const tenantId = input.tenantId ?? 'unknown';
    const taskId = input.taskId ?? 'draft';
    const cacheKey = `drf:${hashKey(`${input.userMessage.slice(0, 2000)}|${input.approvedKnowledge.map((k) => k.sourceId).join(',')}`)}`;
    const hit = this.shared.cache.get<DraftResult>(cacheKey, Date.now());
    if (hit) {
      await this.shared.usage.record({
        tenantId,
        taskId,
        provider: 'cache',
        model: 'cache',
        callType: 'draft',
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        latencyMs: 0,
      });
      return hit;
    }
    const knowledge = input.approvedKnowledge
      .slice(0, 5)
      .map((k) => `- [${k.sourceId}] ${k.title}: ${k.content.slice(0, 2000)}`)
      .join('\n');
    const result = await runChain({
      entries: this.entries,
      shared: this.shared,
      system:
        'You answer ONLY from the approved notes below. Reply with JSON only, no markdown fences: {"responseText":"short answer","citedKnowledgeIds":["id from notes"],"uncertainty":"low|medium|high","needsHumanReview":boolean}. If the notes do not contain the answer, set responseText to "I do not have an approved answer.", citedKnowledgeIds to [], uncertainty to "high", needsHumanReview to true.',
      user: `Approved notes:\n${knowledge}\n\nStyle: ${input.responseStyle.slice(0, 200)}\nMessage: ${input.userMessage.slice(0, 4000)}`,
      timeoutMs: this.shared.config.ROUTER_TIMEOUT_DRAFT_MS,
      tenantId,
      taskId,
      callType: 'draft',
      parse: (raw) => DraftResultSchema.parse(raw),
    });
    this.shared.cache.set(cacheKey, result, this.shared.config.ROUTER_CACHE_TTL_DRAFT_S * 1000, Date.now());
    return result;
  }
}

export interface RouterSet {
  classifier: RouterClassificationProvider;
  drafter: RouterDraftProvider;
  shared: RouterShared;
}

/**
 * Build router providers from env. Returns null when MODEL_ROUTER=off.
 * Fail closed: router mode with zero usable provider keys throws.
 */
export function createRouterFromEnv(
  raw: Record<string, string | undefined>,
  usage: UsagePort,
  fetchImpl?: FetchImpl
): RouterSet | null {
  const config = RouterConfigSchema.parse(raw);
  if (config.MODEL_ROUTER === 'off') return null;
  const keys: Record<RouterProviderId, string | undefined> = {
    groq: config.GROQ_API_KEY,
    gemini: config.GEMINI_API_KEY,
    openrouter: config.OPENROUTER_API_KEY,
  };
  const usable = (chain: string): ChainEntry[] => {
    let entries = parseChain(chain).filter((e) => keys[e.provider]);
    if (config.MODEL_ROUTER === 'multi' && config.ROUTER_ALLOW_AUTO_ROUTER === 'true' && keys.openrouter) {
      entries = [...entries, { provider: 'openrouter', model: 'openrouter/free' }];
    }
    if (config.MODEL_ROUTER === 'openrouter') entries = entries.filter((e) => e.provider === 'openrouter');
    return entries;
  };
  const classifyChain = usable(config.ROUTER_CLASSIFY_CHAIN);
  const draftChain = usable(config.ROUTER_DRAFT_CHAIN);
  if (classifyChain.length === 0 && draftChain.length === 0) {
    throw new ProviderError('router_no_keys:configure a provider key', 'unavailable', false);
  }
  const shared: RouterShared = {
    config,
    keys,
    health: new HealthTracker(),
    quota: new QuotaLedger({
      groq: config.ROUTER_QUOTA_GROQ_DAY,
      gemini: config.ROUTER_QUOTA_GEMINI_DAY,
      openrouter: config.ROUTER_QUOTA_OPENROUTER_DAY,
    }),
    cache: new ResponseCache(),
    usage,
    fetchImpl: fetchImpl ?? defaultFetch,
  };
  return {
    classifier: new RouterClassificationProvider(classifyChain, shared),
    drafter: new RouterDraftProvider(draftChain, shared),
    shared,
  };
}
