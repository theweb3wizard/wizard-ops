# Wizard Ops — Starter (Phase 0 Baseline)

Phase 0 deliverable: reproducible local engineering foundation. Mock mode by default. No paid credentials required.

> Status: scaffold, not production-safe. Do not connect to a real community. See `STARTER_STATUS.md` and `../docs/07_BUILD_ROADMAP.md`.

## Prerequisites

- Node.js LTS `>=22.12.0` (`node --version`)
- npm (ships with Node)
- Git (repo setup comes after baseline verification)
- No OpenAI / Telegram / Neon credentials needed for Phase 0.

## Install

```powershell
cd starter
npm ci
```

`npm ci` uses `package-lock.json` for a reproducible install. Do not commit `node_modules/`.

## Commands

```powershell
npm run typecheck     # tsc --noEmit
npm test              # vitest run (deterministic, mock only)
npm run lint          # eslint .
npm run format:check  # prettier --check .
npm run format        # prettier --write .
npm run build         # tsc -p tsconfig.build.json -> dist/
npm run dev           # wrangler dev (local worker, mock mode)
```

CI (`.github/workflows/ci.yml`) runs install → typecheck → lint → format:check → test → build.

## Environment separation

| Env         | `APP_ENV`     | `MOCK_AI` | Secrets                                    |
| ----------- | ------------- | --------- | ------------------------------------------ |
| development | `development` | `true`    | local `.env` only, never committed         |
| staging     | `staging`     | `true`    | Wrangler secrets / platform secret storage |
| production  | `production`  | `true`    | Wrangler secrets / platform secret storage |

Live model access (`MOCK_AI=false`) is blocked until Phase 4. The config loader (`packages/config/src/config.ts`) fails closed:

- `MOCK_AI=false` requires `OPENAI_API_KEY` + `DATABASE_URL`, else boot/request returns 503 with no side effects.
- `staging`/`production` require `TELEGRAM_WEBHOOK_SECRET` + `DATABASE_URL`.
- `MAX_MODEL_CALLS_PER_TASK` must be 1–5; `MAX_OUTPUT_TOKENS` 1–2000; budgets `>= 0`.

Copy and edit locally (never commit real values):

```powershell
Copy-Item .env.example .env
```

See `.env.example` for all keys and safe defaults.

## Secret rules

- Never paste bot tokens, API keys, or DB URLs into source, chat, or dashboard bundles.
- Dev: `.env` (gitignored). Staging/prod: `wrangler secret put <NAME>`.
- Logs and `/health` never include secret values.
- Separate credentials per environment. Rotate without downtime (re-`put` secret, redeploy).

## Mock behavior

`packages/models/src/mockProvider.ts` is pure and deterministic:

- `mockClassify(text)` — keyword routing, same input → same output, no network/randomness.
- `mockDraft({ userMessage, approvedKnowledge })` — abstains with `uncertainty: high` when knowledge is empty; otherwise cites only supplied `sourceId`s. Output always validates against `DraftResultSchema`.

Model output is a proposal only. Authorization lives in `packages/policy/` + future durable policy (Phase 2).

## Free-model router (zero budget)

Research: `docs/10_MODEL_ROUTING_RESEARCH.md`. Implementation: `packages/models/src/router.ts`.

```powershell
MODEL_ROUTER=multi
MOCK_AI=false
DATABASE_URL=postgres://...
GROQ_API_KEY=...     # classification primary (strict JSON)
GEMINI_API_KEY=...   # draft workhorse (high daily quota)
OPENROUTER_API_KEY=  # optional overflow chain (:free models, data_collection:deny)
```

- Router classes implement the existing provider interfaces, so the bounded pipeline,
  call caps, budget reserve/reconcile, usage ledger, and safe-escalate paths work unchanged.
- Rotation across chain entries happens _inside_ one provider call (one pipeline call).
- Per-model health scoring with cooldowns, per-provider daily quota ledgers, 429 rotation,
  classification/draft caching, mock keyword classifier as the final fallback.
- Token cost is $0 on all legs; usage rows still record tokens and latency.
- Fail closed: router mode with zero provider keys throws at startup.
- Re-verify live model slugs, limits, and JSON-schema support before pilot (checklist in the report).

## Migrations workflow (documented, not yet automated)

1. `migrations/0001_initial_schema.sql` is a proposal. Review it before applying.
2. Apply manually to a dev Neon project:
   ```powershell
   # psql $env:DATABASE_URL -f migrations/0001_initial_schema.sql
   ```
3. No migration runner is wired yet (Phase 1 adds durable intake + outbox). Never point a dev migration at production.
4. Record applied migrations in `docs/08_PROGRESS_AND_HANDOFF.md` commands section.

## Health check

```powershell
npm run dev
# GET http://127.0.0.1:8787/health -> {"ok":true,"app":"wizard-ops","mode":"mock","env":"development"}
# Misconfigured env -> {"ok":false,"error":"misconfigured"} 503, no side effects
```

## What Phase 0 does NOT do

- No DB persistence, queue, Telegram sends, live OpenAI calls, dashboard, auth, billing, or retention workflows. Those are Phase 1+.

## Phases 1–8 (implemented after Phase 0)

- Phase 1: durable intake (`packages/db`, `packages/queue`, `packages/workflows/src/intake.ts`, migrations `0002`).
- Phase 2: policy boundary (`packages/policy`: registry, roles, guard, approvals, switches, rate limits, budgets; migration `0003`).
- Phase 3: Telegram adapter + idempotent sender (`packages/telegram`, `packages/observability/src/audit.ts`).
- Phase 4: model pipeline + cost controls (`packages/models/src/providers.ts`, `pipeline.ts`, `usage.ts`).
- Phase 5: knowledge + corrections (`packages/knowledge`, migration `0004` FTS).
- Phase 6: backbone processor + evals (`packages/workflows/src/processor.ts`, `metrics.ts`, `tests/evalsPhase6.test.ts`).
- Phase 7: operations API (`apps/worker/src/api.ts`, `packages/auth` dev stub) + console (`apps/dashboard`).
- Phase 7 console delivered in full: hash-routed sidebar (Home, Communities, Inbox/Activity,
  Approvals, Knowledge & Playbook, Reports, Settings, Usage & Plan, Team, Help), sign-in with
  dev token held in session memory only, approval confirm-echo against exact backend
  action/args/expiry, pause/resume with confirmation, loading/empty/error/denied states,
  unimplemented spec items marked Planned (never faked). Dashboard `typecheck` + `vite build` green.
- Phase 8: retention/deletion (`deleteTenant`, `purgeOlderThan`), `docs/09_THREAT_MODEL_AND_OPERATIONS.md`, `SECURITY_REVIEW.md`.
- Free-model router: `docs/10_MODEL_ROUTING_RESEARCH.md` (Groq strict-JSON classify, Gemini Flash-Lite drafts, OpenRouter `:free` overflow, health/cooldowns, quotas, caching) + `packages/models/src/router.ts` + `tests/router.test.ts`. `MODEL_ROUTER=off` default keeps mock behavior; no paid model required.

Run the full gate: `npm run typecheck && npm test && npm run lint && npm run format:check && npm run build`.

## Dashboard console (Phase 7)

```powershell
cd apps/dashboard
npm install
npm run dev     # http://127.0.0.1:5173, proxied /api -> worker at :8787
```

Full manager console: sidebar navigation with hash routes, Home health, Communities
connect flow, Inbox/Activity, Approvals with exact-args confirmation preview, Knowledge &
Playbook editor, Reports, Settings, Usage & Plan, Team, Help. Enter a dev token such as
`dev-t1-owner-alice` (development only, session memory only). Registration, billing
checkout, imports, and sandbox preview are marked Planned in the UI until backends exist.
The API enforces everything; the UI is a convenience layer.
