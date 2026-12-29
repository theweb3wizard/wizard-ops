> 0.2 change-control release: see [release verification](../docs/RELEASE_VERIFICATION.md) and [hosted gate](../docs/SUPERVISED_BETA.md); this original assessment is historical, not a new independent audit. The managed Access verifier, approval watcher and consent gate have automated coverage; hosted customer-data clearance is still withheld.

# Historical Security Review — Backend Backbone (Phase 6 gate, 10 Oct 2026 build)

Scope: `starter/` Phases 0–6 as implemented. Verdict: **no known critical issue in mock/local
paths; NOT cleared for customer data or side effects** — blockers below must close first.

## Checked (with evidence)

- [x] Prompt injection cannot modify policy/permissions — retrieved content and messages are data;
      registry/switches have no write path from model output (`tests/evalsPhase6`, `backbonePhase6`).
- [x] Deny-by-default allowlist in code (`packages/policy/src/registry.ts`, `guard.ts`).
- [x] Risk tiers; Tier 3+ approval-gated; critical operator-only, never model-authorized.
- [x] Tenant isolation: `tenant_id` checks + scoped getters; cross-tenant tests pass
      (`policyPhase2`, `apiPhase7`, `knowledgePhase5`).
- [x] Secrets: none in code/logs/UI/prompts; live adapters fail closed without keys; `/health`
      and audit leak clean (`worker.test`, `backbonePhase6`).
- [x] Rate limits (per-scope), budgets (reserve→reconcile, per-task caps), kill switches tested.
- [x] Input validation at intake (Zod, size caps, unknown-type ignore); output validation before
      any action (schemas, citation-subset, caps).
- [x] Approvals: scoped, expiring, single-use, exact-args, execution-time revalidation.
- [x] Audit: append-only, tenant-scoped, policy version recorded. Usage: every mock call recorded.
- [x] Idempotency: dedupe keys, send-once intents, ambiguous-send reconcile, lease sweep.

## Blockers (must close before pilot)

1. No managed auth (dev stub only; refuses staging/production).
2. No live provider verification (model IDs, pricing, terms, beta status).
3. No staging outage/rollback/kill-switch drills on real infra.
4. Retention/privacy notice unsigned; no backup/restore drill evidence.
5. Neon/Queues production wiring not yet deployed; atomicity constraints must be re-verified there.

## Residual risks

- FTS thresholds untuned for real phrasing; monitor `no_approved_knowledge` rate.
- Telegram platform changes (permissions, rate limits) need re-testing per release.
- Mock confidence profile differs from live models; re-run evals against live outputs in staging.
