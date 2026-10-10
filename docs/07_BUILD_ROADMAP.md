# Wizard Ops — Build Roadmap

**Status:** Active  
**Baseline:** 10 October 2026  
**Product/architecture authority:** `01_Product_Decisions.docx`, `02_Technical_Blueprint.docx`, `03_BUILD_ORDER_AND_ACCEPTANCE.md`, and `06_DECISION_REGISTER.md`. This roadmap sequences and operationalizes those decisions; it does not silently supersede them.

## Product outcome

Build a supervised, Telegram-first community operations assistant for small and growing Web3 communities. The first release handles supported member questions, approved community knowledge, manager corrections, routine summaries, and approval-gated operational proposals. Application code—not a model—owns tenant identity, policy, permissions, approvals, quotas, execution, and audit.

**Architecture choice:** a deterministic, bounded workflow with model-assisted classification and drafting; not an open-ended autonomous loop or multi-agent system. Every phase uses the simplest implementation that meets its acceptance gate.

## Non-negotiable release boundaries

- Start in deterministic mock mode; no API key or real side effect is needed to run tests.
- Treat community messages, documents, retrieved content, and model output as untrusted data.
- Deny unknown actions by default. Model confidence and prompt instructions never authorize an action.
- Tenant scope is mandatory at every API, repository, queue, model context, report, and background-job boundary.
- Punitive moderation, official announcements, settings changes, billing, ownership, and security changes are never automatically authorized by the model. Punitive actions require scoped human approval in the initial product; critical account/security changes remain operator-only.
- Auto-replies and welcome behavior default off and require explicit community opt-in; replies must be grounded in approved knowledge.
- Bound model calls, output size, concurrency, retries, retention, and spend. Show safe degraded behavior when a limit or dependency is unavailable.
- Do not start dashboard UI/UX design until the backend architecture/backbone gate below passes.
- Do not start payments, Discord, embeddings/vector search, or multi-agent orchestration without evidence and an explicit decision to revisit scope.
- “Production ready” requires automated verification and operational readiness plus a supervised pilot; passing unit tests alone is not production proof.

## Phase 0 — Baseline and runnable engineering foundation

**Deliverable:** a reproducible TypeScript project with clear entry points, scripts, environment boundaries, migrations workflow, and deterministic local mocks.

- [ ] Confirm the starter is the implementation source; inspect all project docs and code before restructuring.
- [ ] Check current provider/runtime versions, SDK support, pricing, terms, and account-specific limits from official sources at implementation time.
- [ ] Add dependency lockfile, formatting/lint/typecheck/test/build scripts, and CI checks using project-appropriate tools.
- [ ] Make mock mode deterministic and fail closed if live mode is selected without required configuration.
- [ ] Establish development/staging/production configuration separation and secret-handling rules.
- [ ] Document local setup and run commands; confirm clean install and clean test run.

**Gate:** a fresh checkout can install, typecheck, test, and run locally without paid credentials; secrets are not tracked; failures are visible.

## Phase 1 — Durable Telegram event intake

**Deliverable:** Telegram webhook → validated event → durable deduplication/task → queue → bounded worker lifecycle.

- [ ] Strictly validate webhook secret, JSON, supported Telegram update types, and input size; reject unknown payload fields from the processing contract.
- [ ] Resolve `(bot, chat)` to exactly one active tenant; reject ambiguous/unmapped/paused connections safely.
- [ ] Persist minimal event metadata with a unique `(bot_id, update_id)` constraint.
- [ ] Make durable acceptance and queue publication recoverable (transactional outbox or an equivalent design); never acknowledge an event that can be silently lost.
- [ ] Implement finite task states, atomic task claims/leases, bounded retries/backoff, deadlines, idempotency, and dead-letter visibility.
- [ ] Ignore bot-authored messages, unsupported event types, and out-of-scope messages safely.
- [ ] Emit redacted structured lifecycle events and correlation IDs from the first vertical slice.

**Gate:** duplicate/out-of-order updates do not duplicate tasks or side effects; queue/database/provider failures are recoverable or visible; webhook acknowledgements match durable acceptance semantics.

## Phase 2 — Policy, identity, tenant isolation, and approvals

**Deliverable:** code-enforced authorization boundary applied consistently to HTTP, queue, database, model, and action paths.

- [ ] Define action registry, risk classes, role matrix, state transitions, and policy versioning.
- [ ] Scope repository APIs by tenant and resource; enforce consistent tenant foreign-key relationships and transactional ownership checks.
- [ ] Enforce membership/role checks server-side; do not trust tenant IDs supplied by clients or models.
- [ ] Add per-tenant pause and global side-effect kill switch, checked immediately before execution.
- [ ] Add approval records scoped to exact action arguments, tenant, resource, actor, expiry, and policy context; enforce one-time use and execution-time revalidation.
- [ ] Add global/tenant/chat/user/endpoint rate limits as applicable and hard task/model budgets.
- [ ] Keep punitive moderation and other high-impact actions approval-gated; critical actions operator-only.
- [ ] Add cross-tenant and adversarial tests before adding any live model or Telegram side effect.

**Gate:** tests prove a model cannot bypass a denial, expired/replayed/wrong-scope approvals cannot execute, kill switches block side effects, and tenant A cannot access tenant B data through any tested path.

## Phase 3 — Telegram adapter and safe execution

**Deliverable:** isolated Telegram transport adapter with least privilege, bounded API behavior, and auditable outbound actions.

- [ ] Keep Telegram API calls behind typed adapter interfaces; validate destinations, arguments, and bot permissions.
- [ ] Add response parsing, rate-limit handling, timeouts, retry classification, and explicit permanent/transient errors.
- [ ] Prevent duplicate sends where the platform does not provide idempotency (persist an execution intent and define ambiguous-timeout reconciliation; do not blindly retry an uncertain send).
- [ ] Record proposed, authorized, attempted, and confirmed action outcomes separately.
- [ ] Never place bot tokens in client bundles, prompts, logs, or tenant-readable data.
- [ ] Exercise with a dedicated test bot/community before any customer group.

**Gate:** only allowlisted, policy-authorized actions reach Telegram; retries and ambiguous responses cannot silently broaden or duplicate actions; every side effect has a tenant-scoped audit record.

## Phase 4 — Bounded model pipeline and cost controls

**Deliverable:** provider-neutral classification/drafting contracts, strict validation, deterministic mock provider, bounded live adapter, and usage ledger.

- [ ] Verify chosen model IDs, provider API behavior, structured-output support, SDK/runtime compatibility, pricing, data handling, and beta status before implementation.
- [ ] Define narrow classification and drafting interfaces; keep provider SDKs out of domain/policy code.
- [ ] Validate outputs with strict schemas, limits, allowed enums, and same-tenant retrieved-source checks.
- [ ] Treat model confidence as advisory; model output is a proposal only.
- [ ] Add provider timeouts, bounded retries/fallback, task call/token caps, concurrency limits, and explicit unknown/error behavior.
- [ ] Reserve budget before calls where feasible; reconcile actual usage and record provider/model/version, tenant, task, tokens, latency, and estimated cost.
- [ ] Enforce per-tenant and global spend ceilings; stop nonessential AI work with a manager-visible explanation when exhausted.
- [ ] Return no answer or escalate when data is missing, output is invalid, or grounding is insufficient.

**Gate:** deterministic mocks pass the same contracts; invalid/failed/over-budget calls cannot result in a side effect; provider failures degrade safely and usage is accountable.

## Phase 5 — Approved knowledge and correction-to-competence loop

**Deliverable:** tenant-owned approved playbooks, measured retrieval, grounded drafts, and manager-controlled corrections.

- [ ] Implement tenant-scoped playbook versions, approval status, audit history, and deletion.
- [ ] Use PostgreSQL full-text search first; set and evaluate explicit no-result/low-confidence behavior before drafting.
- [ ] Supply only relevant approved same-tenant facts to drafts; validate every cited ID against that task's retrieval results.
- [ ] Add feedback linked to task, playbook version, and error category without retaining unnecessary raw message content.
- [ ] Let the model propose changes only; require manager approval to publish durable playbook changes.
- [ ] Support inspect, compare, rollback, and deletion; avoid cross-tenant learning from private data.
- [ ] Add consent/privacy-reviewed regression examples and compare similar cases before/after changes.

**Gate:** absent knowledge never becomes an invented project fact; corrections are scoped, reviewable, reversible, and tested against repeatable cases.

## Phase 6 — Backend architecture/backbone release gate

**Deliverable:** a proven backend vertical slice and test/evaluation/operations foundation. This is the mandatory gate before dashboard UI/UX design begins.

- [ ] Run integration tests across webhook → persistence/outbox → queue → policy → mock model → grounded result/action proposal → audit/usage.
- [ ] Add eval cases for routine support, unknown facts, ambiguity, prompt injection in user/retrieved content, approval bypass, cross-tenant access, duplicate events, retries, provider 429/5xx, timeouts, kill switch, and budget exhaustion.
- [ ] Establish metrics separately for task success, routing, grounding, unsafe/blocked action attempts, escalation, latency, retries, cost, and repeated correction errors.
- [ ] Verify logs redact message bodies/secrets by default and link task/trace IDs without conflating audit with debug logs.
- [ ] Document threat model, data-flow/trust boundaries, retention/deletion, incident response, and known residual risks.
- [ ] Review architecture for accidental broad permissions, duplicate execution, races, stale approval, and tenant leaks.

**Gate:** all critical policy/isolation/reliability tests pass; no known critical security issue remains; core workflow has deterministic integration coverage and explainable failure states. A security review is required before real customer data or side effects.

## Phase 7 — Authenticated manager operations interface

**Deliverable:** dashboard UX begins only after Phase 6 passes; backend APIs remain the authorization source of truth.

- [ ] Select and document a managed authentication provider and account/session lifecycle before implementing sign-in.
- [ ] Enforce tenant membership/roles on every server operation and protect sensitive actions against CSRF/session misuse as relevant to the chosen stack.
- [ ] Build operational essentials first: connect/status, pause, approved knowledge, pending approvals, task/failure history, usage/cost, audit visibility.
- [ ] Require explicit confirmation for approvals and show exact action/resource/arguments/expiry before execution.
- [ ] Avoid exposing bot/provider secrets or unrestricted database capabilities to the browser.
- [ ] Test access control, empty/error/loading states, keyboard/accessibility, and mobile/responsive operation before pilot.

**Gate:** an authorized manager can safely operate a pilot and inspect/stop work without direct database access; unauthorized users cannot inspect or change tenant data.

## Phase 8 — Production operations, privacy, and deployment readiness

**Deliverable:** repeatable deployment and recoverable, monitored operation.

- [ ] Choose and validate hosting/database/auth configuration, queue topology, regions, quotas, and current plan limits.
- [ ] Separate development, staging, and production secrets/data; use platform secret storage and document rotation.
- [ ] Add reviewed database migration/rollback strategy, backups, restore drill, and data deletion/export workflow.
- [ ] Define retention by data category and publish customer-facing privacy/processing/support procedures before onboarding.
- [ ] Add actionable error/cost/queue lag/dead-letter/provider health alerts; set operational SLOs and runbooks.
- [ ] Add dependency, secret, and static analysis checks; pin lockfile and review supply-chain risk.
- [ ] Test deploy, rollback, kill switch, quota exhaustion, queue outage, database outage, provider outage, and recovery in staging.
- [ ] Perform a prelaunch security/privacy review and fix blockers.

**Gate:** staging drills pass; incidents are detectable and reversible; deletion, backup recovery, limits, access controls, and deployment/rollback steps are documented and practiced.

## Phase 9 — Supervised Telegram pilot

**Deliverable:** small, opt-in pilot with read/draft-first behavior, human oversight, clear support, and measurable outcomes.

- [ ] Recruit up to five suitable communities and confirm operator contacts, bot permissions, expectations, and data handling.
- [ ] Start observe/draft mode; enable only manager-selected low-risk replies after explicit configuration and review.
- [ ] Keep punitive moderation off; require scoped human approval for high-impact actions.
- [ ] Monitor safety, false positives, grounding, latency, spend, uptime, and manager corrections; respond to incidents before resuming.
- [ ] Evaluate the documented project thresholds: at least 3/5 report meaningful routine-work reduction, at least 3/5 remain engaged after two weeks, no known critical safety incident, corrections measurably reduce repeated errors, and costs are visible/bounded.
- [ ] Do not expand autonomy or claim improvement without repeated, comparable evidence.

**Gate:** pilot results and incidents are reviewed; product decisions and risk controls are updated from evidence before broader launch.

## Phase 10 — Post-pilot decisions only

- [ ] Decide whether payment integration is justified by validated usage and willingness-to-pay; preserve hard usage limits meanwhile.
- [ ] Reassess Discord only after Telegram pilot success; reuse domain/policy contracts, but implement independent platform permissions and tests.
- [ ] Add embeddings/vector retrieval only if retrieval evaluations demonstrate FTS is insufficient.
- [ ] Add additional models/frameworks/agents only with measured quality, cost, or maintenance evidence.

## Working protocol

1. Read this roadmap and `08_PROGRESS_AND_HANDOFF.md` at the start of a new session.
2. Update the progress/handoff record after each meaningful phase, test result, decision, or blocker.
3. Keep changes phase-sized; preserve user edits and never claim a gate passed without recorded evidence.
4. Ask the owner when an unresolved product choice affects security, data handling, customer experience, or architecture; record the answer in `06_DECISION_REGISTER.md`.
5. Keep phase work ordered. Do not begin UI/UX design before Phase 6's backend gate.
6. Use the repository test/typecheck/build commands recorded in progress; report exact failures and commands.
