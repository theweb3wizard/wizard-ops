# Starter Scaffold Status

Backend backbone implemented (Phases 0–8, mock-first, local stand-ins). Not cleared for
customer data or side effects — see `SECURITY_REVIEW.md` blockers.

## Implemented and tested (69 tests green)

- TypeScript project skeleton with typecheck/lint/format/test/build + CI.
- Fail-closed env config (mock default; live/staging/prod requirements enforced).
- Deterministic mock classification/draft providers.
- Durable intake: webhook gate, dedupe `UNIQUE(bot_id, update_id)`, tasks state machine,
  idempotency keys, outbox recovery, lease/retry/dead-letter sweep. Migrations `0002`.
- Policy boundary: action registry, roles, guard, scoped expiring single-use approvals with
  exact-args revalidation, kill switches, rate limits, budgets. Migration `0003`.
- Telegram adapter: typed sends, retry classification, idempotent send-once intents,
  ambiguous-send reconcile, tenant-scoped audit.
- Model pipeline: provider interfaces, Decisions→Responses fallback, caps, budget
  reserve/reconcile, usage ledger, abstain-on-unknown, citation-subset checks.
- Knowledge: versioned tenant-scoped playbooks, keyword retrieval with thresholds,
  propose→approve→rollback corrections, regression evals. Migration `0004` FTS.
- Backbone processor + eval gate + metrics; operations API with server-side authz;
  full React console (sidebar, onboarding/connect, inbox, approvals with confirm-echo,
  knowledge, reports, settings, usage, team, help; Planned markers, no faked controls);
  retention/deletion helpers.

## Not yet done (needs owner + live infra)

- Managed auth provider (dev stub refuses staging/production).
- Neon/Queues production wiring + atomicity re-verification.
- Live provider verification (model IDs, pricing, terms, beta status).
- Staging outage/rollback/kill-switch/backup drills with evidence.
- Retention sign-off + privacy notice; pilot communities + support procedures.

Do not connect this to a real community until the blockers in `SECURITY_REVIEW.md` close.
