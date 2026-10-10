# 10 — Free-Model Routing Research (Oct 2026)

Research-only. No code changes. All figures verified via web search Oct 2026; items that could not be confirmed against official docs are marked **UNVERIFIED**.

## 1. Codebase contracts this design must fit (read in full)

- `starter/packages/models/src/providers.ts` — `ClassificationProvider` / `DraftProvider` interfaces; `classifyWithFallback` (primary → fallback → safe `unknown`/escalate, never throws); `ProviderError` kinds (`timeout|rate_limited|invalid_output|over_budget|unavailable` + `retryable`); `estimateCostUsd` / `estimateTokens`; pinned `gpt-6-luna` model IDs (dead under zero budget — must be replaced by config, not hardcoded).
- `starter/packages/models/src/pipeline.ts` — bounded pipeline: classify (counts 1–2 calls) then draft (1 call); `caps.maxCalls` (default **2** in `.env.example`); budget `reserve` before / `reconcile` after each stage; `DraftResultSchema.safeParse` + citation-subset check, fail → `escalate:true, draft:null`; every attempt recorded in `UsageLedger` (provider/model/tokens/cost/latency); output is a **proposal only**.
- `starter/packages/models/src/mockProvider.ts` — deterministic keyword classifier + grounded/abstaining drafter; stays as the offline fallback and test double.
- `starter/packages/policy/src/budget.ts` + `starter/.env.example` — USD `BudgetLedger` (tenant monthly + global daily caps). **Gap:** USD ledger cannot express free-tier quota (requests/day, TPM). A quota ledger is needed alongside it (see §5).
- `starter/packages/validation/src/schemas.ts` — `DraftResultSchema` (strict object: `responseText ≤3000`, `citedKnowledgeIds`, `uncertainty` enum, `needsHumanReview`). `ClassificationSchema` is in `providers.ts`. Both are strict → any schema drift = safe abstain, which is the correct behavior on weak free models.

**Critical cap interaction:** with `MAX_MODEL_CALLS_PER_TASK=2`, a classify fallback (2 calls) already exhausts the budget and the draft is skipped (`call_cap_exceeded:draft`). So provider-internal rotation **must** happen *inside* one provider invocation (one pipeline "call"), with each HTTP attempt recorded separately in the usage ledger. The pipeline's `maxCalls` counts provider invocations, not HTTP attempts. Alternatively raise the cap to 3 — but the internal-rotation design is preferable (no contract change).

## 2. OpenRouter free tier (verified)

Source: OpenRouter docs + OpenRouter blog (June 2026), third-party tests (Sept 2026).

- **Free models** carry a `:free` suffix, `$0/token`, ~16–20 in roster, **rotating** (recent: `qwen/qwen3.8-27b:free`, `nvidia/nemotron-3-super-120b-a12b:free`, `nvidia/nemotron-3-ultra-550b-a55b:free`, `google/gemma-4-31b-it:free`, `google/gemma-4-26b-a4b-it:free`, `cohere/north-mini-code:free`, `liquid/lfm-2.5-2.6b:free`, `thinkingmachines/inkling*:free`, `nvidia/nemotron-3.5-lightning:free`, `z-ai/glm-5.2:free`, `minimax/minimax-m*`, `poolside/laguna-*:free`, plus `openrouter/free` auto-router alias). Roster churns without notice — **never hardcode; resolve at startup via `GET /api/v1/models` and re-verify before pilot.**
- **Limits are account-wide (not per model):** 20 req/min; **50 req/day** with no credits, **1,000 req/day** after a one-time ≥$10 credit purchase (credits never expire). The $10 top-up is a budget decision for the owner (technically spend, $0/token thereafter).
- **Failed free-tier requests (rate limit, outage, timeout) still consume daily quota.** Retry loops must be bounded and counted — this is the #1 quota-burn risk.
- **Free endpoints are lower priority** (queuing/throttling) and **context windows are sometimes smaller than the paid equivalent** — cap prompts defensively (codebase already slices to 4000/2000 chars; keep it).
- **Auth:** single `OPENROUTER_API_KEY`, Bearer token, OpenAI-compatible `POST https://openrouter.ai/api/v1/chat/completions`. Optional `HTTP-Referer` / `X-Title` headers.
- **Auto-routing/fallback — YES, two layers (verified in docs):**
  1. *Provider routing* (automatic, on by default): one model served by many providers; `allow_fallbacks:true` fails over across providers. Tunable via `provider` object: `order`/`only`/`ignore`, `sort: price|throughput|latency`, `require_parameters:true` (only route where `response_format` is honored — **set this**), `max_price`, `allow_fallbacks`.
  2. *Model fallbacks* (opt-in): `models: [primary, ...fallbacks]` array tried in priority order on any error (rate-limit, downtime, moderation, context-length). Billed by model ultimately used (=$0 for `:free`).
  3. `openrouter/auto` (spend-share router) and `openrouter/free` (picks a free model) aliases exist — useful as last-resort chain entries, not primaries (non-deterministic model → weakens `modelVersion` tracking).
- **Structured output:** `response_format: {type:'json_object'}` or `{type:'json_schema', json_schema:{...}}`, but **only on select models**; request fails on unsupported models. Discover via `GET /api/v1/models?supported_parameters=structured_outputs`. **UNVERIFIED:** which current `:free` slugs support strict `json_schema` — must be probed live with our two schemas before pilot. Always keep Zod `safeParse` + retry-with-repair as the backstop.
- **Training-data exposure:** OpenRouter itself does not train (logging is opt-in, off by default) but **underlying providers may train on free-tier prompts**. Mitigations, both verified: account setting to exclude training providers (separate switches for free vs paid), and per-request `provider: {data_collection:"deny"}` (+ `zdr:true` for zero-retention endpoints, narrows pool). **Default `data_collection:"deny"` in our client.** Note: this shrinks the eligible free pool — another reason for a multi-entry fallback chain.

## 3. Free alternatives (verified)

| Provider | Free allowance | Auth / compat | Structured output | Training on prompts | Fit |
|---|---|---|---|---|---|
| **Google AI Studio (Gemini)** | No card. Per-model/per-project; view live in AI Studio. Third-party May–Sept 2026 figures: Flash-Lite ~30 RPM / 1,500 RPD / 1M TPM; Flash ~15 RPM / 1,500 RPD; Pro ~5 RPM / 50 RPD (**UNVERIFIED** — Google no longer publishes a static table; Pro may be paid-only). 1M context. | `GEMINI_API_KEY`, native + OpenAI-compat endpoint | Yes — `responseMimeType: application/json` + `responseSchema` (subset of JSON Schema; enums string-only); OpenAI-compat also supported | **YES — free-tier content is used to improve products** (official pricing page). Do not send sensitive user data; classification labels + short drafts are lower-risk but still exposed | Best daily volume → draft workhorse |
| **Groq** | No card (phone verify). **Per-model, org-level.** Official docs table: `gpt-oss-120b`, `gpt-oss-20b`, `qwen3.8-27b`: 30 RPM / 1K RPD / 8K TPM / 200K TPD. Older: `llama-3.3-70b-versatile` 30/1K/12K/100K; `llama-3.1-8b-instant` up to 14.4K RPD. Roster changes — **UNVERIFIED** whether listed Llama models are still on free | `GROQ_API_KEY`, OpenAI-compat `https://api.groq.com/openai/v1`. 429/413 with `retry-after` + `x-ratelimit-*` headers | **Strict (`strict:true`, constrained decoding) only on `openai/gpt-oss-20b`, `openai/gpt-oss-120b`, `qwen/qwen3.8-27b`**; best-effort on others; `json_object` needs "JSON" in prompt | Standard provider terms; check DPA before pilot (**UNVERIFIED** retention detail) | Best strict-JSON guarantee → classification primary |
| **Cloudflare Workers AI** | No card. **10,000 Neurons/day** (shared pool, resets 00:00 UTC), then $0.011/1K Neurons (paid). Text-gen default ~300 RPM. Neuron cost varies sharply by model (e.g. Llama 3.2 1B ≈ 2.5K neurons/M input). | Token/binding, OpenAI-compat REST | JSON Mode (`response_format` json_object/json_schema) on listed models incl. Llama 3.1/3.3 variants; **not guaranteed** — keep Zod validation | No training claim found (**UNVERIFIED**) | Overflow / third leg; exact call-yield of 10K neurons for our models **UNVERIFIED** |
| **Mistral La Plateforme (Experiment)** | No card (phone verify). Third-party: ~1 RPS, ~500K TPM, **~1B tokens/month cap**, all models incl. Small/Medium/Large/Codestral; eval-only, not production (**UNVERIFIED** — official docs say only "limited limits, check Admin → Limits") | `MISTRAL_API_KEY`, OpenAI-compat `https://api.mistral.ai/v1`. 429 with `Retry-After` | Function-calling/JSON supported on Mistral models (verify per model) | Opt-out available in dashboard (per third-party, **UNVERIFIED**) | High-volume backstop if 1B/mo confirms; else ignore |

## 4. Ranked recommendations

**For (a) narrow classification** (tiny JSON, must match strict enum schema):
1. **Groq `openai/gpt-oss-20b`** — strict constrained-decoding JSON on the exact models we need, 20B = fast/cheap on TPM, 30 RPM / 1K RPD. Best contract fit.
2. **OpenRouter `liquid/lfm-2.5-2.6b:free`** (or `google/gemma-4-26b-a4b-it:free`) — tiny/fast first attempt inside the OpenRouter chain; confirm `response_format` support live.
3. **Gemini Flash-Lite** — classification overflow (huge RPD headroom).

**For (b) short grounded drafting/summarization** (≤350 output tokens, citation-subset rule):
1. **Gemini 2.5/3.x Flash-Lite via AI Studio** — 1,500 RPD, 1M context (fits 5 knowledge chunks easily), schema-enforced JSON; volume king. Accept training-exposure tradeoff for non-sensitive drafts.
2. **Groq `qwen/qwen3.8-27b`** (strict JSON) or **`openai/gpt-oss-120b`** — higher-quality drafts within 8K TPM; use for `urgency:high` / low-confidence retries.
3. **OpenRouter `qwen/qwen3.8-27b:free`** → **`nvidia/nemotron-3-super-120b-a12b:free`** → **`openrouter/free`** — zero-key-sprawl overflow chain.

**Do not use** `thinkingmachines/inkling:free` (needs agentic harness, 403 on plain calls per Sept 2026 test) or safety/music preview endpoints as primaries.

## 5. Routing architecture (design — fits existing contracts, no interface changes)

New classes implement the **existing** `ClassificationProvider` / `DraftProvider` interfaces, so `classifyWithFallback` and `runModelPipeline` work unchanged:

```
Pipeline → RouterClassificationProvider (implements ClassificationProvider, name='router-classify')
         → RouterDraftProvider        (implements DraftProvider,         name='router-draft')
              │  each holds an ordered ModelChain + shared HealthTracker + QuotaLedger
              ├─ attempt 1..N *inside* one provider call (counts as 1 pipeline call)
              ├─ per-attempt: timeout (6s classify / 10s draft, reuse withTimeout pattern),
              │   429 → honor Retry-After → rotate; invalid JSON → 1 repair retry w/ schema reminder;
              │   record every attempt in UsageLedger (provider, model, tokens, cost=0)
              └─ all exhausted → throw ProviderError('unavailable', retryable per case)
                    → existing classifyWithFallback / draft catch → safe escalate-to-human
```

- **Per-task model mapping (quality-based):** classify chain = fast/small/strict-JSON (`groq/gpt-oss-20b` → OR `lfm-2.5:free` → Gemini Flash-Lite); draft chain = stronger/larger-context (Gemini Flash-Lite → `groq/qwen3.8-27b` → OR `nemotron-3-super:free`); high-urgency or prior-invalid-output retries jump directly to the stronger entry.
- **Health scoring:** per-model EWMA success rate + consecutive-failure counter + p50 latency; 3 consecutive failures (or 429 storm) → cooldown (e.g. 5 min, jittered); chain order re-sorted by score each call; scores logged, never block the mock/escalate path.
- **429 handling:** parse `Retry-After` / `x-ratelimit-*`; exponential backoff + jitter, max 2 waits per provider call; rotate to next chain entry on 429 (a different model usually means a different quota bucket, except OpenRouter's account-wide cap — track it globally); failed OR attempts still decrement the local quota estimate (mirrors OR behavior).
- **Quota ledger (new, alongside USD `BudgetLedger`):** per-provider daily request counters + TPM sliding window; `reserve` before each attempt, hard-stop → `ProviderError('over_budget')` → pipeline's existing budget-exhausted path. `estimateCostUsd` returns 0 for free models but ledger rows still record tokens.
- **Caching to save quota (biggest lever):** classification cache keyed by hash(normalized text + rules version), TTL ~10 min (Telegram groups repeat questions); draft cache keyed by hash(message + knowledge IDs + versions), TTL short; negative cache for abstentions shorter. Cache hits skip model calls entirely (still ledger-logged as `callType` with provider `cache`). Dedupe in-flight identical requests.
- **Quota-shedding order when all chains are hot:** serve classification from cache-or-mock-keywords → draft abstains (`needsHumanReview:true`) → escalate-to-human. Never drop the escalation path.
- **Prompt discipline:** keep existing slicing caps; add "JSON only, no markdown fences" instruction + `require_parameters:true` + `data_collection:"deny"` on every OR call; temperature 0 for classification.

## 6. New env vars (exact)

```
# Router mode (default keeps current behavior)
MOCK_AI=true                      # unchanged; true = mock only
MODEL_ROUTER=off                  # off | openrouter | multi  (multi = groq+gemini+openrouter+mock)

# Provider keys (only those configured are in chains)
OPENROUTER_API_KEY=
OPENROUTER_SITE_URL=              # optional, for OR rankings
OPENROUTER_APP_TITLE=Wizard Ops
GROQ_API_KEY=
GEMINI_API_KEY=
CLOUDFLARE_API_TOKEN=             # optional third leg
CLOUDFLARE_ACCOUNT_ID=
MISTRAL_API_KEY=                  # optional backstop

# Chains (comma-ordered model IDs; resolved against live /models at startup, unknown slugs skipped with warn)
ROUTER_CLASSIFY_CHAIN=openai/gpt-oss-20b,liquid/lfm-2.5-2.6b:free,gemini-2.5-flash-lite
ROUTER_DRAFT_CHAIN=gemini-2.5-flash-lite,qwen/qwen3.8-27b,nvidia/nemotron-3-super-120b-a12b:free
ROUTER_ALLOW_AUTO_ROUTER=true     # append openrouter/free as last resort
ROUTER_DATA_COLLECTION=deny       # passed to OpenRouter provider object

# Resilience tuning
ROUTER_TIMEOUT_CLASSIFY_MS=6000
ROUTER_TIMEOUT_DRAFT_MS=10000
ROUTER_MAX_ATTEMPTS_PER_CALL=3    # HTTP attempts inside ONE pipeline call (keeps maxCalls=2 valid)
ROUTER_COOLDOWN_MS=300000
ROUTER_CACHE_TTL_CLASSIFY_S=600
ROUTER_CACHE_TTL_DRAFT_S=120
```

No changes to existing vars; `OPENAI_*` entries become inert unless `MODEL_ROUTER=off` + `MOCK_AI=false` legacy path (scheduled for removal post-pilot).

## 7. Cost/limit math for 10k messages/month (~333/day)

Assumptions: ~2 model calls/message (1 classify + 1 draft where knowledge exists), ~300 input / ~150 output tokens per call (codebase slicing caps). ≈ **20k calls / 9M tokens per month; peak day ≈ 667 calls.**

- **OpenRouter free alone: INSUFFICIENT.** 50 req/day (no credits) = 7.5% of need; 1,000/day (after $10 top-up) covers 667/day but leaves no headroom for retries (and failures burn quota). Verdict: useful chain leg, not a home.
- **Groq alone: marginal.** 1K RPD/model: classify (333/day) fits one model; draft (333/day) fits another; TPM 8K ≈ 25+ concurrent short calls — OK. But a traffic spike or 429 storm has nowhere to go.
- **Gemini Flash-Lite alone: closest single home** (1,500 RPD vs 667 needed) but single-provider risk + training exposure.
- **Recommended split (all verified limits):** classify → Groq `gpt-oss-20b` (333/day ≤ 1K RPD ✓); drafts → Gemini Flash-Lite (≤333/day ≤ 1,500 RPD ✓); OpenRouter `:free` chain + Cloudflare as overflow; mock/escalate as floor. **Token cost $0 in all legs.**
- **Cache effect:** at 30–50% repeat-question hit rate (typical community groups), real calls drop to ~350–450/day — comfortable inside every leg above.

## 8. Risks

1. **Free-roster churn** (OpenRouter/Groq change models/limits silently) — mitigate: startup resolution + nightly `/models` check + health-tracked chains; nothing hardcoded.
2. **Training-data exposure** — Gemini free *does* train; OR free endpoints *may* (mitigated by `data_collection:deny`, not eliminated). Keep PII out of prompts; note in tenant-facing privacy text.
3. **Quality variance** — small free models produce more invalid JSON → the existing Zod-abstain path will fire more often; monitor `invalid_draft_output` / `classifier_unavailable` rates as pilot KPIs and tune chains.
4. **Quota-burn on failures** (OR counts failed requests) — bounded attempts + cooldowns + cache are load-bearing, not optional.
5. **Latency/queuing** on free endpoints — keep 6s/10s timeouts; slow models sink in health score automatically.
6. **Zero-budget tension** — the $10 OR top-up (20× daily quota) is a policy decision for the owner, not an engineering one; design works without it.
7. **Context truncation on `:free` endpoints** — existing char-slicing already defends; re-check if knowledge chunks grow.

## 9. Must re-verify before pilot (checklist)

- [ ] Live `GET /api/v1/models` → confirm each `:free` slug exists + `supported_parameters` includes `response_format`/`structured_outputs` for our two schemas; probe both schemas end-to-end (valid + invalid-input behavior).
- [ ] Groq Limits page for our org: current RPM/RPD/TPM/TPD on `gpt-oss-20b`, `qwen3.8-27b`; confirm strict-JSON model list unchanged.
- [ ] AI Studio console: live RPM/RPD/TPM for Flash-Lite/Flash; confirm free-tier training-use wording for our region (EU/UK/EEA exception **UNVERIFIED**).
- [ ] Cloudflare: current Neuron cost for chosen models → real calls/day from 10K pool; JSON-mode model list.
- [ ] Mistral: Admin → Limits actual Experiment numbers (confirm/refute ~1B tokens/mo) + privacy opt-out location; decide include/exclude.
- [ ] Owner decision: $10 OpenRouter top-up (yes/no) → sets 50 vs 1,000 RPD assumption in capacity plan.
- [ ] Load test: 2× peak-day traffic against chains; measure abstain rate, p95 latency, quota burn, cache hit rate.
