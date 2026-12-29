# Wizard Ops — product code, dashboard, and ops scripts

> Historical implementation notes below refer to the 0.1 pilot, not the current release.
> Start from the [0.2 overview](../README.md) and [supervised beta runbook](../docs/SUPERVISED_BETA.md).
> Use `npm run demo` for the no-credentials synthetic demo. Legacy live polling is disabled;
> existing production URLs and integrations are not verified by this branch.

This folder is the whole product. The worker that reads Telegram, the packages that decide what to do, the manager console, the database migrations, the tests that prove the safety rules, and the scripts that deploy everything.

> Status: working pilot, live on Cloudflare + Neon. Real Telegram traffic flows through it. The remaining gaps (managed login, supervised pilot with real communities) are listed honestly in `SECURITY_REVIEW.md`.

## Where things run

| Piece                | Live address                                                 | Notes                                                                   |
| -------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Worker API + webhook | `https://wizard-ops-worker-production.wizardops.workers.dev` | Webhook, REST API, queue consumer, 2-minute cron watcher                |
| Manager console      | `https://wizard-ops-console.vercel.app`                      | Pre-pointed at the worker API above                                     |
| Database             | Neon Postgres project `wizard-ops`                           | 12 tables, migrations in `migrations/`                                  |
| Bot                  | `@COMMUNITY_WIZARD_BOT` on Telegram                          | Webhook mode in production, polling locally with `scripts/run-live.cjs` |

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

## Environment variables

All keys live in gitignored `.env` locally and in Cloudflare secret storage in production. Nothing secret is ever committed (CI and local git hooks both check).

| Variable                                                                | Required     | What it is                                                          |
| ----------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------- |
| `TELEGRAM_BOT_TOKEN`                                                    | live         | Bot token from BotFather                                            |
| `TELEGRAM_BOT_ID`                                                       | live         | Numeric bot id (dedupe key scope)                                   |
| `TELEGRAM_WEBHOOK_SECRET`                                               | staging/prod | Shared secret Telegram sends per webhook call                       |
| `DATABASE_URL`                                                          | live         | Neon Postgres connection string                                     |
| `MOCK_AI`                                                               | always       | `true` for deterministic mock brain, `false` for real models        |
| `MODEL_ROUTER`                                                          | always       | `off` (mock), `openrouter`, or `multi` (Groq + Gemini + OpenRouter) |
| `GROQ_API_KEY`                                                          | router       | Free key, classifies messages                                       |
| `GEMINI_API_KEY`                                                        | router       | Free key, writes drafts                                             |
| `OPENROUTER_API_KEY`                                                    | optional     | Overflow lane for free models                                       |
| `ROUTER_CLASSIFY_CHAIN`                                                 | router       | Ordered model list for classification                               |
| `ROUTER_DRAFT_CHAIN`                                                    | router       | Ordered model list for drafting                                     |
| `GLOBAL_DAILY_AI_BUDGET_USD`                                            | always       | Hard daily ceiling, default 2                                       |
| `DEFAULT_TENANT_MONTHLY_AI_BUDGET_USD`                                  | always       | Per-community monthly ceiling, default 5                            |
| `MAX_MODEL_CALLS_PER_TASK`                                              | always       | 1 to 5, default 2                                                   |
| `MAX_OUTPUT_TOKENS`                                                     | always       | 1 to 2000, default 350                                              |
| `LOCAL_SINGLE_TENANT`                                                   | local runner | `1` auto-maps unknown chats to the pilot workspace (dev only)       |
| `TELEGRAM_SEND_LIVE`                                                    | local runner | `1` lets the runner send real Telegram messages                     |
| `GITHUB_PAT` / `VERCEL_TOKEN` / `NEON_API_KEY` / `CLOUDFLARE_API_TOKEN` | ops scripts  | Operator keys for deploys, never app runtime                        |

Fail-closed rules: live mode without `DATABASE_URL` refuses to boot. Router mode without any provider key throws at startup. Staging and production without a webhook secret return 503 and do nothing.

## Scripts (`scripts/`, all runnable, no secrets inside)

| Script              | What it does                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `migrate.cjs`       | Applies `migrations/` in order to Neon                                                        |
| `run-live.cjs`      | Local runner: Telegram polling, Neon processing, approval watcher, API on :8787               |
| `test-live.cjs`     | Runs the live-Neon integration test with `DATABASE_URL` from `.env`                           |
| `e2e-live.cjs`      | Full synthetic path against live infra (intake, draft, approval, send attempt, ledger rows)   |
| `router-live.cjs`   | Smoke test for real Groq/Gemini keys with synthetic prompts                                   |
| `cloud-loop.cjs`    | Cloud proof: temp-maps a probe chat, sends via production webhook, verifies Neon rows, unmaps |
| `probe-webhook.cjs` | Checks webhook secret accept/reject on the live worker                                        |
| `set-webhook.cjs`   | Points Telegram at a webhook URL                                                              |
| `cleanup-probe.cjs` | Archives synthetic probe knowledge so it can never be cited                                   |
| `cf.cjs`            | Runs wrangler with the Cloudflare token from `.env` (plus `secret` subcommand)                |
| `vc.cjs`            | Runs Vercel deploys with the token from `.env` (scrubbed from output)                         |

## API endpoints (all tenant-scoped, session-checked)

| Method + path                     | Who                            | What                                        |
| --------------------------------- | ------------------------------ | ------------------------------------------- |
| `GET /health`                     | anyone                         | Liveness, mode, env, db backend. No secrets |
| `POST /webhooks/telegram`         | Telegram (secret header)       | Durable intake, dedupe, queue               |
| `GET /api/status`                 | any member                     | Mode, pause state, pending count, usage     |
| `GET /api/tasks`                  | any member                     | Task history, filterable by state           |
| `GET /api/approvals`              | any member                     | Pending approvals                           |
| `POST /api/approvals/:id/approve` | owner/admin/operator/moderator | Preview first, then confirm with exact args |
| `POST /api/approvals/:id/reject`  | same                           | Reject with role check                      |
| `GET /api/knowledge`              | any member                     | Approved entries                            |
| `POST /api/knowledge`             | owner/admin/operator           | Create draft entry                          |
| `POST /api/knowledge/:id/approve` | owner/admin                    | Publish an entry                            |
| `POST /api/pause` / `/api/resume` | owner/admin                    | Stop and resume side effects immediately    |
| `GET /api/usage`                  | any member                     | Measured calls and estimated cost           |
| `GET /api/audit`                  | owner/admin/operator           | Consequential action history                |

## Deploying

Worker (Cloudflare), after `npm run` gate passes and `MODEL_ROUTER` is set:

```powershell
node scripts/cf.cjs secret TELEGRAM_BOT_TOKEN TELEGRAM_BOT_TOKEN --env production
node scripts/cf.cjs secret DATABASE_URL DATABASE_URL --env production
# ... same for TELEGRAM_BOT_ID, TELEGRAM_WEBHOOK_SECRET, GROQ_API_KEY, GEMINI_API_KEY
node scripts/cf.cjs deploy --env production
node scripts/set-webhook.cjs
```

Console (Vercel), pre-pointed at the worker:

```powershell
node scripts/vc.cjs deploy --prod --yes --name wizard-ops-console \
  --build-env VITE_API_BASE_URL=https://wizard-ops-worker-production.wizardops.workers.dev
```

The deploy checklist, queue names, cron schedule, costs, and rollback live in `../docs/11_CLOUDFLARE_SETUP.md` and `../docs/09_THREAT_MODEL_AND_OPERATIONS.md`.

## Environment separation

| Env         | `APP_ENV`     | `MOCK_AI` | Secrets                                    |
| ----------- | ------------- | --------- | ------------------------------------------ |
| development | `development` | `true`    | local `.env` only, never committed         |
| staging     | `staging`     | `true`    | Wrangler secrets / platform secret storage |
| production  | `production`  | `true`    | Wrangler secrets / platform secret storage |

Live model access (`MOCK_AI=false`) uses the free-model router. The config loader (`packages/config/src/config.ts`) fails closed:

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

## Migrations

`node scripts/migrate.cjs` applies `migrations/0001` through `0005` in order to the Neon project in `DATABASE_URL`. It splits statements safely for the Neon driver and prints the resulting tables. Review a migration file before applying it, and never point a dev run at the production database.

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
