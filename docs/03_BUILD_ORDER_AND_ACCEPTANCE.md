# Build Order and Acceptance Criteria

## Phase 0 — Project setup
- [ ] Install a current Node.js LTS release and Git.
- [ ] Create the repository and TypeScript workspace.
- [ ] Keep secrets in local environment variables during development and in platform secret storage after deployment.
- [ ] Configure linting, formatting, and automated tests.
- [ ] Make mock model mode the default.
- [ ] Add database migrations and a local `.env` file excluded from version control.

**Acceptance:** the project runs locally without paid API credentials; mock mode produces deterministic responses.

## Phase 1 — Telegram event intake
- [ ] Create a Telegram bot using the official BotFather flow.
- [ ] Store the token only as a server-side secret.
- [ ] Implement webhook secret validation.
- [ ] Validate and normalize incoming update payloads.
- [ ] Persist `update_id` under a unique constraint.
- [ ] Enqueue only after durable acceptance.
- [ ] Ignore bot-authored messages and unsupported update types safely.

**Acceptance:** invalid webhook requests are rejected; duplicate updates do not create duplicate tasks.

## Phase 2 — Policy and tenant boundaries
- [ ] Add tenant/chat connection mapping.
- [ ] Implement deny-by-default action registry.
- [ ] Implement risk categories and approval requirements.
- [ ] Add tenant/global kill switches.
- [ ] Add rate limits and budget checks.
- [ ] Add cross-tenant isolation tests.

**Acceptance:** a model request cannot bypass code-enforced permissions, even when the model proposes a disallowed action.

## Phase 3 — Model provider adapters
- [ ] Define a `ClassificationProvider` interface.
- [ ] Implement Decisions API adapter only after confirming current API access and SDK version.
- [ ] Implement Responses API structured-output fallback.
- [ ] Add GPT-6 Luna draft/summarization calls.
- [ ] Validate all outputs with schemas.
- [ ] Set timeouts, maximum calls, output-token caps, and bounded retries.
- [ ] Record model ID, usage, latency, task ID, and estimated cost.

**Acceptance:** provider failure, invalid output, or exhausted budget results in a safe fallback, not an unapproved action.

## Phase 4 — Knowledge and correction loop
- [ ] Add approved playbook entries scoped by tenant.
- [ ] Start with PostgreSQL full-text search.
- [ ] Draft answers from approved knowledge only.
- [ ] Allow manager corrections with a reason/category.
- [ ] Propose playbook changes rather than applying them silently.
- [ ] Version, approve, inspect, roll back, and delete playbook changes.
- [ ] Add repeatable regression cases for corrected errors.

**Acceptance:** corrections are reviewable and reversible; unsupported facts are not invented.

## Phase 5 — Manager dashboard
- [ ] Connect/disconnect Telegram community.
- [ ] Configure approved knowledge and response style.
- [ ] Configure which low-risk behaviors are enabled.
- [ ] Review pending approvals.
- [ ] View task history, failure states, costs, and usage.
- [ ] Pause a community immediately.

**Acceptance:** a manager can operate a supervised pilot without directly editing the database.

## Phase 6 — Reporting and paid beta
- [ ] Generate weekly operational summaries.
- [ ] Show measured usage and estimated costs per tenant.
- [ ] Enforce included allowance and explicit quota-exhaustion behavior.
- [ ] Add payment integration only after usage and willingness-to-pay are better understood.
- [ ] Document privacy, retention, deletion, and support procedures.

**Acceptance:** usage is metered from the first real model call; no unlimited free production promise.

## Phase 7 — Supervised pilot
Initial target: five communities. These are project-specific success thresholds, not industry benchmarks:
- [ ] At least 3/5 communities report meaningful reduction in routine work.
- [ ] At least 3/5 remain actively engaged after two weeks.
- [ ] No known critical safety incident in supervised beta.
- [ ] Corrections measurably reduce repeated errors on a repeatable evaluation set.
- [ ] Cost per community is visible and compatible with plausible contribution margin.
- [ ] Any critical incident blocks autonomy expansion until investigated.

## Phase 8 — Discord
Only begin after Telegram pilot evidence supports expansion. Reuse domain/policy logic, but build and test a separate platform adapter and platform-specific permission model.
