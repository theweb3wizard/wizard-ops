# Wizard Ops — Threat Model, Data Flow, and Operations

**Baseline:** 10 October 2026 build (Phases 0–8 implemented, mock-first).
**Audience:** operators, reviewers, and the supervised-pilot team.
Prelaunch security/privacy review must close the blockers in §7 before customer data or side effects.

## 1. Threat model (OWASP Excessive Agency framing)

| Layer | Untrusted input | Control |
|---|---|---|
| L1 Input | Telegram messages, callbacks, uploaded captions | Webhook secret, Zod validation, size caps, bot-authored ignore |
| L2 Context | Retrieved playbook text, quoted history | Approved same-tenant only, citation-subset check, never policy |
| L3 Model | Hallucination, mis-calibrated confidence | Strict schemas, abstain-on-unknown, confidence never authorizes |
| L4 Tools | Telegram sends, approvals, playbook writes | Allowlist registry, scoped one-time approvals, idempotent sender, kill switches |
| L5 Infra | Tokens, keys, DB, queue | Server-side secrets only, per-env credentials, no secrets in logs/UI/prompts |

Lethal-trifecta status: the agent reads untrusted external content and holds tenant data, so the
third leg (external communication) is gated by code: only allowlisted sends, approval-gated
moderation, operator-only critical actions, global + per-tenant kill switches.

## 2. Data flow and trust boundaries

```
Telegram Bot API --(webhook secret, HTTPS)--> Worker /webhooks/telegram
  --> validate + normalize --> resolve (bot,chat)->tenant [boundary: unmapped/paused ignored]
  --> persist update UNIQUE(bot_id,update_id) --> create task (idempotency key)
  --> queue publish (outbox: failure leaves `received` for sweeper)
  --> consumer claims lease --> policy/rate/budget gates
  --> classify (Decisions w/ fallback) --> retrieve approved same-tenant knowledge
  --> draft (Responses) --> citation-subset validation
  --> authorize (code) --> send-once (idempotent) OR approval proposal
  --> audit + usage + metrics (tenant-scored reads)
```

Boundaries: HTTP intake, tenant resolution, policy gate, approval consume (exact-args, expiry,
single-use, revalidated), transport (idempotency keys, ambiguous-send reconcile), read APIs
(session + membership enforced server-side).

## 3. Retention, export, deletion

- Default retention: task/update metadata 90 days, audit 180 days, usage 365 days (billing),
  raw message excerpts only where needed and never in logs. Final values need owner sign-off.
- Purge helpers: `AuditLog.purgeOlderThan`, `UsageLedger.purgeOlderThan` (tested).
- Workspace deletion: `deleteTenant` on every store (updates, tasks, connections, approvals,
  audit, usage, playbooks). Secrets/credentials revoked separately via platform secret storage.
- Export: tenant-scoped reads (`/api/tasks`, `/api/usage`, `/api/audit`) serve access requests.

## 4. Incident response

1. Trigger per-tenant pause (`POST /api/pause`) or global kill (operator console) — side effects
   halt within one task cycle; in-flight tasks re-check before send.
2. Triage via trace: task → lifecycle events → first-failure step → retrieval/policy spans.
3. Duplicate-send suspicion: check execution-intent state; `ambiguous` requires explicit reconcile.
4. Budget incident: ledger shows per-tenant/task spend; lower automation, raise caps only with
   explicit confirmation + audit record.
5. Critical incident blocks autonomy expansion until investigated (pilot gate).

## 5. SLOs, alerts, runbooks

- SLOs (pilot): webhook ack p95 < 1s (durable accept), processor success > 99% excl. provider
  outages, no duplicate sends, approval decision p95 < 4h (human-dependent, tracked not paged).
- Alerts: queue depth growth, dead-letter (`failed`) count, provider 429/5xx rate, spend > 80% cap,
  kill-switch state changes, repeated `ambiguous_send`.
- Runbooks live with the dashboard: each alert links to task history, first-failure step, and the
  pause control.

## 6. Deployment, migration, rollback

- Migrations apply in order `migrations/0001..0004` via reviewed runner (`psql $DATABASE_URL -f`),
  dev first, backup before prod, never dev migrations against prod.
- Worker: `wrangler deploy` per env (staging → verify → production). Rollback = redeploy prior
  version + confirm `/health` + spot-check `/api/status`.
- Queue/DB outage drill (staging): stop consumer → depth grows, webhook still durably accepts →
  restore → sweeper drains, no duplicates. Provider outage drill: live calls fail → escalations
  rise, zero unapproved sends.

## 7. Residual risks and prelaunch blockers

- [ ] BLOCKER: managed auth provider not yet selected (dev stub refuses non-development).
- [ ] BLOCKER: no staging drill evidence yet (queue/DB/provider outage, rollback, kill switch).
- [ ] BLOCKER: retention windows and privacy notice pending owner/legal sign-off.
- [ ] BLOCKER: live provider verification pending (model IDs, pricing, data terms, beta status).
- [ ] Risk: Telegram `retry_after` respected, but platform behavior changes need re-test.
- [ ] Risk: in-memory stores are local stand-ins; Neon + Queues wiring must preserve the tested
      constraints (unique keys, tenant scoping, lease atomicity) — see §8.
- [ ] Risk: FTS threshold tuning needs pilot data; embeddings only with eval evidence.

## 8. Production wiring notes (Neon + Queues)

- Preserve: `UNIQUE(bot_id, update_id)`, `UNIQUE(idempotency_key)`, `tenant_id` on every row and
  in every query, `tasks(state, next_attempt_at)` index, `playbook_entries` GIN index.
- Claim/lease must be a single atomic `UPDATE ... WHERE state='queued'` (or `SELECT FOR UPDATE`).
- Queue consumer: at-least-once; idempotency keys + execution intents make redelivery safe.
- Secrets via `wrangler secret put` per env; separate dev/staging/production credentials.
