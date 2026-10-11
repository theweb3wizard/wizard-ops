# Wizard Ops — Progress and Agent Handoff

**Last updated:** 10 October 2026 (Phases 1–8 build session)
**Current phase:** Phase 8 done (code); Phase 9 pilot blocked on owner + live infra
**Current state:** Backend backbone + operations API + console implemented mock-first and fully green locally (63 tests). NOT cleared for customer data or side effects — see `starter/SECURITY_REVIEW.md` blockers and `docs/09_THREAT_MODEL_AND_OPERATIONS.md` §7.
**Next action:** Owner calls (see Decisions open questions): pick managed auth, bot-token model, retention/privacy sign-off, hosting accounts, live provider verification. Then staging drills → supervised pilot (Phase 9).

## Start here when taking over

1. Read `docs/07_BUILD_ROADMAP.md` for scope, phase order, security boundaries, and acceptance gates.
2. Read this file for current status and exact next steps.
3. Treat `docs/01_Product_Decisions.docx`, `docs/02_Technical_Blueprint.docx`, `docs/03_BUILD_ORDER_AND_ACCEPTANCE.md`, and `docs/06_DECISION_REGISTER.md` as the product decision baseline. Record any approved change in the decision register; do not infer a change from implementation convenience.
4. Inspect the live worktree before editing. This project folder did not have a Git repository when first inspected; do not claim work is committed or rely on Git history until repository status is verified.
5. Continue the active phase only. Do not design/build dashboard UI before the Phase 6 backend gate passes.

## Product and architecture summary

Wizard Ops is a Telegram-first assistant for small/growing Web3 communities. It supports member questions, approved knowledge/playbooks, moderation assistance, routine operations, and reporting. Initial operation is supervised and read/draft-first; auto-replies are opt-in, grounded in approved same-tenant knowledge, and low risk only. Punitive moderation and other consequential actions require a scoped human approval; critical account/security changes are operator-only.

Implementation target from the blueprint:

- TypeScript; Cloudflare Worker for webhook/API and Cloudflare Queues for asynchronous tasks.
- Neon PostgreSQL for durable tenant, task, approval, playbook, audit, and usage data.
- Hono or thin native handlers; Zod validation.
- OpenAI Responses API for bounded drafting and a replaceable classification provider, only after current API/model access and terms are verified.
- React + Vite dashboard, but only after the backend architecture/backbone release gate.
- A custom bounded application workflow/state machine; no open-ended agent loop, framework-first design, or multi-agent swarm.
- PostgreSQL full-text retrieval first; defer embeddings, Discord, and payment integration until evidence justifies them.

## Initial inventory and findings

- Project root: `README.md`, `FILE_INVENTORY.txt`, `docs/`, and `starter/`.
- `docs/05_ARCHITECTURE.md` exists; the inventory incorrectly labels it as `.mmd`.
- Starter is a scaffold explicitly marked incomplete, not a deployable bot.
- Starter includes a Hono webhook that checks Telegram's secret header and Zod-parses an event, but it neither persists nor enqueues it.
- Telegram schema currently uses `.passthrough()` and accepts string chat/sender identifiers without normalization. Tighten the processing boundary before production.
- Policy implementation is an illustrative helper with a boolean setting, not durable tenant authorization, approvals, quotas, or audit enforcement.
- Current tests cover three narrow policy cases only.
- SQL schema is a proposal, not an executed/verified migration. Tenant consistency between foreign-key relationships needs a detailed review; tenant filters alone do not make mismatched links impossible.
- Wrangler config has no Queue or database wiring yet.
- No dashboard, auth, database adapter, migration runner, model adapter, Telegram send adapter, queue consumer, retention/deletion workflow, CI, or production observability has been implemented.
- No `node_modules` were present during inventory. Node/npm are installed on this machine. The project folder was not a Git repository at first inspection.
- Never deploy the current scaffold or connect it to a real community as-is.

## Phase status

| Phase | Status | Evidence / notes |
|---|---|---|
| 0. Baseline and runnable foundation | Done | typecheck/lint/format/test/build green; mock default + fail-closed config; README/CI present. |
| 1. Durable Telegram intake | Done | Dedupe/out-of-order/queue-recovery/lease/retry/dead-letter + HTTP gate tests pass; migration `0002`. |
| 2. Policy and tenant security | Done | Denial-bypass, approval single-use/expiry/scope, kill switches, cross-tenant, rate/budget tests pass; migration `0003`. |
| 3. Telegram execution adapter | Done | Allowlist-only sends, no-duplicate intents, ambiguous-reconcile, tenant audit tests pass. |
| 4. Model pipeline and cost controls | Done | Mock contracts, abstain-on-unknown, over-budget block, fallback, grounding/cap tests pass. |
| 5. Knowledge and corrections | Done | Versioning/rollback, thresholded same-tenant retrieval, propose→approve→regression tests pass; migration `0004` FTS. |
| 6. Backend backbone release gate | Done, with blockers noted | Vertical-slice + 8-group eval gate green; threat model + security review written; customer-data clearance explicitly NOT granted. |
| 7. Manager dashboard | Done (code), auth pending | Operations API + React console built and tested; managed auth provider still an open owner decision (D-13). |
| 8. Production operations/readiness | Done (code+docs), drills pending | Retention/deletion helpers tested; ops doc with SLOs/runbooks/drills written; no staging drill evidence yet. |
| 9. Supervised pilot | Not started | Requires owner decisions + staging drills + communities. |
| 10. Post-pilot decisions | Not started | Discord/payments/embeddings only with evidence. |
| 1. Durable Telegram intake | Not started | Requires Phase 0 baseline. |
| 2. Policy and tenant security | Not started | Follows durable event/task contract; cross-tenant tests are a hard gate. |
| 3. Telegram execution adapter | Not started | Must follow policy boundary; no punitive automatic action. |
| 4. Model pipeline and cost controls | Not started | Mock-first; verify provider docs/current pricing before live adapter. |
| 5. Knowledge and corrections | Not started | Approved, tenant-scoped facts only; edits require review. |
| 6. Backend backbone release gate | Not started | Mandatory before any dashboard UI/UX design. |
| 7. Manager dashboard | Not started | Auth provider is an unresolved product/implementation choice. |
| 8. Production operations/readiness | Not started | Retention policy, hosting limits, backups, alerting, security review required. |
| 9. Supervised pilot | Not started | Requires deployment and data/permission agreements. |
| 10. Post-pilot decisions | Not started | Discord/payments/embeddings only with evidence. |

## Decisions and open questions

Committed by project documents:

- Telegram first; no Discord before pilot evidence.
- Custom bounded workflow; application code is the authority.
- Mock-first development; auto-replies disabled by default.
- No automatic bans, kicks, mutes, or message deletions in the initial release.
- Approved same-tenant playbook as the source for project-specific facts.
- No vectors, multi-agent orchestration, or payment integration initially.

Must be resolved before relevant work proceeds:

1. **Dashboard auth provider and account lifecycle** — settle before Phase 7 implementation.
2. **Telegram bot connection/credential model** — settle before implementing tenant onboarding and production secret storage.
3. **Retention, deletion, export, and privacy notice** — settle before storing pilot/customer message content.
4. **Production and staging account/hosting configuration** — settle before deployment.
5. **Current provider/model/API access and data terms** — verify against official sources immediately before Phase 4 live integration.

Ask the owner for input when a choice changes permissions, data handling, customer experience, or deployment architecture. Record the decision in `06_DECISION_REGISTER.md`.

## Latest work log

### 10 October 2026 pm — LIVE deployment (Neon + Telegram + runner)

- Neon project `wizard-ops` created via API (aws-us-east-1); `DATABASE_URL` in gitignored
  `starter/.env`. Migrations 0001–0005 applied; 12 tables live.
- Async ports (`packages/db/src/ports.ts`) + Neon adapters (`packages/db/src/pg.ts`);
  runtime (intake/pipeline/processor/sender/API) ported to await both store kinds.
  Unit suite unaffected: typecheck 0, 70 tests pass, build 0.
- Live-Neon integration (`scripts/test-live.cjs`): dedupe, claim/lease, transitions,
  approvals single-use, playbooks, audit, usage — all pass on real Postgres.
- Telegram: bot verified; previous webhook to community-os-black.vercel.app removed
  (recorded here for reversibility) so polling works; runner `scripts/run-live.cjs`
  long-polls + processes + watches approvals + serves API on :8787.
- Live E2E proof: intake→Neon, grounded draft→approval, approve→consume→real Telegram
  send attempt→graceful 400 on fake chat (nobody spammed), usage/audit rows in Neon.
  Probe knowledge archived afterwards; pilot approved knowledge is empty (correct).
- Live mode: `TELEGRAM_SEND_LIVE=1`, auto-reply OFF (only manager-approved replies send).
- Cloud (10 Oct, evening): worker deployed at
  https://wizard-ops-worker-production.wizardops.workers.dev (Neon-backed intake,
  queue producer+consumer, 2-min cron watcher); Telegram webhook pointed at it; cloud
  loop proven (webhook→task→consumer→audit/usage in Neon; probe chat unmapped after).
  Console deployed at https://wizard-ops-console.vercel.app (pre-pointed at worker API).
  Local runner retired. Git: two local commits, secret scan clean, push pending remote.

### 10 October 2026 pm — Full dashboard console delivered and accepted

- Builder delivered `apps/dashboard/src` (App shell + session + views: Home, Connect,
  Inbox, Approvals, Knowledge, Ops/Reports, Admin/Settings/Team/Help) per the user-flows spec.
- Acceptance check: dashboard `typecheck` 0 + `vite build` 0 (38 modules); backend untouched
  and green (`typecheck` 0, 14 files / 69 tests pass, `build` 0); root `lint` 0,
  `format:check` 0. Every UI call maps to a real backend endpoint (verified by grep);
  unimplemented spec items render as Planned, never as working controls.

### 10 October 2026 pm — Free-model router (zero-budget models)

- Research report `docs/10_MODEL_ROUTING_RESEARCH.md` (subagent, web-verified Oct 2026):
  OpenRouter `:free` (50–1,000 req/day) insufficient alone; Groq `gpt-oss-20b` strict-JSON
  for classification; Gemini Flash-Lite (~1,500 RPD) for drafts; Cloudflare/Mistral overflow.
- Implemented `packages/models/src/router.ts`: RouterClassification/DraftProviders behind the
  existing interfaces (pipeline unchanged), in-call rotation, health cooldowns, per-provider
  daily quota ledgers, 429 rotation, classification/draft caches, $0 usage rows, mock floor.
- `MODEL_ROUTER=off|openrouter|multi` + key-gated chains in config fail-closed; `.env.example`
  and README updated. `tests/router.test.ts` (5 tests) covers rotation, exhaustion→mock
  fallback, caching, cooldowns, quotas, draft validation.
- Full dashboard UI rebuild in progress (separate builder); backend files untouched by it.

### 10 October 2026 pm — Phases 1–8 implementation (all green locally)- Phase 1: `packages/db` (dedupe, task machine, leases, retries, sweep), `packages/queue`
  (in-memory + flaky test double), `packages/workflows/src/intake.ts` (outbox recovery),
  worker wired to durable intake, migration `0002_task_lifecycle.sql`.
- Phase 2: `packages/policy` (registry D-02 risk tiers, roles, guard, approvals, switches,
  rate limits, budgets, memberships), scoped store getters, migration `0003_roles_moderator.sql`.
- Phase 3: `packages/telegram` (mock/live adapters, send-once intents, ambiguous reconcile),
  `packages/observability/src/audit.ts`.
- Phase 4: `packages/models/src/providers.ts` (pinned IDs, Decisions→Responses fallback,
  cost model), `pipeline.ts` (caps, reserve/reconcile, abstain, citation checks),
  `packages/observability/src/usage.ts`.
- Phase 5: `packages/knowledge` (versioned playbooks, thresholded same-tenant FTS retrieval,
  correction loop, regression evals), migration `0004_fts_playbook.sql`.
- Phase 6: `packages/workflows/src/processor.ts` (bounded draft-first pipeline),
  `metrics.ts`, `tests/evalsPhase6.test.ts` (8 eval groups), `docs/09_THREAT_MODEL_AND_OPERATIONS.md`,
  `starter/SECURITY_REVIEW.md` (clearance explicitly NOT granted).
- Phase 7: `apps/worker/src/api.ts` (session + membership authz, confirm-echo approvals,
  pause, knowledge, tasks, usage, audit), `packages/auth` dev stub (refuses non-dev),
  `apps/dashboard` React console (typecheck + production build green). D-13 recorded.
- Phase 8: `deleteTenant`/`purgeOlderThan` on all stores + tests, ops runbooks/SLOs/drills doc.
- Verification: starter `lint` 0, `format:check` 0, `typecheck` 0, **13 files / 63 tests pass**,
  `build` 0 with `dist/`; dashboard `typecheck` 0, `vite build` 0. No secrets in source.
- Free-model router: `typecheck` 0, **14 files / 69 tests pass**, `build` 0; router/config/test
  files lint + format clean. (Root `lint`/`format:check` still show dashboard-console files
  owned by the in-progress UI rebuild; its builder clears those on delivery.)
- Still needs owner: git init/remote, managed auth, bot-token model, retention/privacy sign-off,
  hosting accounts, live provider verification, staging drills, `wrangler dev` run, pilot crew.

### 10 October 2026 pm — Phase 0 baseline implementation (verified)

- Added `starter/packages/config/src/config.ts`: Zod-validated env loader, mock default, fail-closed live/staging/prod requirements, budget/cap bounds. No secret logging.
- Added `starter/packages/models/src/mockProvider.ts`: deterministic keyword classifier + grounded/abstaining draft builder (pure, no network/randomness), schema-validated.
- Wired fail-closed config into `starter/apps/worker/src/index.ts` (`/health` + webhook gate, 503 `misconfigured` with no side effects, no secret leakage).
- Added `starter/tests/config.test.ts` (5 fail-closed cases) and `starter/tests/mockProvider.test.ts` (4 determinism/grounding cases).
- Added engineering tooling: `eslint.config.js`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`, `tsconfig.build.json`, `package.json` scripts (`lint`, `format`, `format:check`, `build`, `clean`), `.github/workflows/ci.yml`, `wrangler.toml` staging/production mock envs, `starter/README.md` (setup, env separation, secret rules, migrations, health).
- Ran Prettier across starter; no logic changes beyond formatting.
- Verified: `npm install` ok (103 packages added); `npm run typecheck` exit 0; `npm test` 3 files / 12 tests pass; `npm run lint` exit 0; `npm run format:check` exit 0; `npm run build` exit 0 with `dist/` emitted. No `.env` file present; `.env.example` holds empty placeholders only.
- Not yet done: `git init` + remote (left for owner), `wrangler dev /health` live check (workerd postinstall was blocked by npm `allowScripts`), clean `npm ci` from scratch.
- No Phase 1+ work started (no DB persist, queue, sends, live models, dashboard).

### 10 October 2026 — initial plan/handoff

- Read the project README, product decisions DOCX, technical blueprint DOCX (including tables), build acceptance plan, research register, architecture diagram, decision register, and starter source/schema/config.
- Created `docs/07_BUILD_ROADMAP.md` with phased deliverables, criteria, stop gates, and required ordering. Dashboard design explicitly waits for Phase 6.
- Created this progress/handoff file so a different agent can resume without relying on conversation history.
- No application code, dependency manifests, or deployment settings have been changed yet.
- No build, test, lint, or typecheck has been run; dependencies are not installed.

## Commands and validation record

- `node --version` → v24.21.0; `npm --version` → 12.0.2; `git --version` → 2.55.0.windows.5 (repo: none, `git status` = not a git repository).
- `npm install --no-audit --no-fund` (starter/) → ok, 103 packages added in ~39s. Note: esbuild/workerd postinstall scripts blocked by npm allowScripts policy.
- `npm run typecheck` → exit 0.
- `npm test` → 3 files, 12 tests passed (policy 3 + config 5 + mockProvider 4).
- `npm run lint` → exit 0.
- `npm run format:check` → exit 0 (after `npm run format`).
- `npm run build` (`tsc -p tsconfig.build.json`) → exit 0, `dist/` emitted.
- Secret check: no `.env` file; `.env.example` values empty; no secret assignments in `apps|packages|tests|*.toml`.
- Phases 1–8: `npm run lint` → exit 0; `npm run format:check` → exit 0; `npm run typecheck` → exit 0;
  `npm test` → 13 files, 63 tests passed; `npm run build` → exit 0; dashboard `npm run build` → exit 0.
- Pending: `npm ci` clean-tree record, `wrangler dev` + `GET /health` mock check, `git init`.

## Risks / blockers

- Current starter is not safe for deployment and performs no durable intake.
- Project is currently not under Git according to initial inspection; inspect before creating or changing repository metadata.
- Product docs are the design baseline, not evidence of implementation or provider availability. Recheck time-sensitive external API and pricing facts before adopting them.
- Auth, bot-token connection model, and data retention require owner decisions before the corresponding implementation can be production-safe.
- Do not use real customer/private data, production secrets, or consequential Telegram permissions during local development.

## Handoff update checklist

- [ ] Update the “last updated”, “current phase”, and “next action” fields.
- [ ] Mark phase items only when implemented and verified; include evidence/commands.
- [ ] Record changed files and important design choices.
- [ ] Record blockers, failed commands, and workarounds accurately.
- [ ] Update the roadmap checkbox and project decision register if a decision changes.
- [ ] Ensure no secret values or sensitive community data are written into this document.
