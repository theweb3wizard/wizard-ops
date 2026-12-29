# Supervised Beta Runbook (0.2)

## Scope and release gate

The local synthetic demo is a reviewable product, not a customer-ready SaaS. The new production mode is intentionally fail-closed until authorized staging setup has been tested. No cloud provider credentials are included. Do not merge or deploy automatically before the release gate.

Before a test involving real users, ensure:

1. Separate staging Cloudflare Worker, queue, database and mock Telegram bot; verify free/paid quotas and avoid unapproved budget exposure.
2. Database backup and migrations through `0006_official_facts.sql` on the isolated database. Review actual database schema. Check tenant uniqueness, expired/revoked version behavior, control-state updates, RLS/least-privilege, encryption at rest and separate key storage. Verify database role and security capabilities.
3. Configure Cloudflare Access for the dashboard and API at the **same protected HTTPS origin**. Build the dashboard with `VITE_MANAGED_LOGIN=true npm --prefix apps/dashboard run build` from `starter/` and review the isolated candidate `wrangler.assurance.toml`. It uses a Workers static-assets binding and only staging queue names; provider setup and a deploy are still required. Enable the proper identity provider/MFA. The public marketing page is separate; only public marketing content is indexable. Use an Access policy scoped to invited operators (dashboard/assets/API), allowing only the specific Telegram webhook path needed for validated requests; never disable Access for dashboard/API.
4. Set server `ACCESS_ISSUER=https://<team>.cloudflareaccess.com`, `ACCESS_AUDIENCE` to that protected application's audience, and `ACCESS_SUBJECT_BINDINGS` as a secret JSON array of exact signed-subject bindings (no wildcard):

       [{"subject":"<identity-provider-access-subject>","userId":"operator-1","tenantId":"<existing-tenant-uuid>","role":"owner"}]

   `CONSOLE_ORIGIN` is the exact origin for POST operations. Verify genuine Access JWTs (not a crafted header). The application verifies signature, issuer/aud, app type, times, and maps only the signed subject to its configured server-side tenant and role. No user-selected roles. Staging must exercise cross-tenant denies, unknown subjects, expiry, authentication egress, refresh and logout.
5. Keep `ASSURANCE_GLOBAL_HOLD=true`, `ASSURANCE_ENABLE_TELEGRAM=false` and `ASSURANCE_PRIVACY_NOTICE_PUBLISHED=false`. The database pause flag defaults true. No real message delivery until each controlled test passes.
6. Publish an accurate notice in a language users understand, review consent with the group owner and any relevant data processors, identify retention/deletion, allow revocation, and confirm [Telegram bot developer terms](https://telegram.org/tos/bot-developers). Do not ingest ordinary group messages. The consent marker **/ask I consent: <support question>** is accepted only after the notice is published. It must not be coerced or presented to people who cannot consent. Any raw answer or secret-like data should not be submitted. Configure only authorized chats; no auto-map.
7. Set official-only mode, verified queue retention and encrypted short-term transport, no model providers, and a dedicated least-privilege bot. Verify safe Telegram response formatting, queue retry/deduplication, valid per-request routing, test-mode false positives, database failure and persistent holds. Explicitly opt in to the staging bot using the three switches above; resume only the staging tenant. Confirm **no real user/customer traffic**.
8. Independently test that archive/conflict after review prevents delivery, duplicate/timeout cannot resend, and pause/global hold/proxy routing is effective across multiple isolates. Reconcile an ambiguous send manually without blind retries.
9. Verify scheduled watcher, outbox recovery, per-tenant retention/deletion/export, backup/restore, rotation, audited access logs/role revocation and incident recovery. The current release does not establish lossless queue recovery or formal atomic revocation/send across DB/network boundaries. Continue to gate customer use until verified.
10. Roll back staging on any failed gate. Do not use the disabled legacy polling runner.

## Core example (synthetic only)

A topic key `bridge-migration` has revision 1 effective 00:00 UTC, expiring 00:00 UTC one day later, and a fictional official HTTPS reference. A later revision uses the same topic with a larger revision number and a new validity window. It becomes **eligible** only after owner/admin approval. If periods overlap, the system holds rather than guessing. At the new revision's effective time, a pending/revoked higher revision blocks fallback to older text.

Official links are human-verified, not dynamically crawled. Keep links in the single source field, never embed them in answer text. Resolution is exact phrase matching, not semantic search. A question referencing several topics, secret-like terms or no known current topic does not become an AI-generated response.

## Endpoint summary

All API routes require a development-only loopback token or configured Access JWT. Tenant and role derive from the verified server-side identity, not the request body.

| Method/path | Purpose |
|---|---|
| GET /api/assurance | Official revision ledger with current/hold counts |
| POST /api/assurance/preview | Read-only `{question}` preview; no output sent |
| POST /api/knowledge | Draft `{title,content,category:"official",officialFact:{topic,revision,aliases,sourceUrl,effectiveAt,expiresAt}}` |
| POST /api/knowledge/:id/approve | Owner/admin verifies and approves immutable revision |
| POST /api/knowledge/:id/archive | Owner/admin revokes eligibility |
| POST /api/approvals/:id/approve | Review then explicit confirmation of exact message; stale official evidence refused |
| POST /api/pause, /api/resume | Persistent tenant hold (hosted); global hold managed by deployment |

Dates are UTC milliseconds, validity windows are half-open [effectiveAt, expiresAt), maximum 366 days. New revisions are immutable and topic/revision pairs unique within a tenant. The approved message includes source, revision and validity expiry, never wallet actions. Stale send attempts are rejected.

## Privacy / operating limitations

Real-user content may appear in queue payloads pending the controlled staging design; no AI provider sees the official-answer path. Group members must actively consent using the approved command after reading a notice. Do not harvest public groups, train models on chat messages, enroll unknown chats, or collect secrets. Redaction heuristics are not guarantees; reject sensitive requests and design deployment access/retention accordingly.

Current limitations: no verified public multi-tenant signup, payment/billing, native dashboard same-origin production deployment, real Access tenant settings, hosted migration verification, real Telegram e2e, independent audit, guaranteed queue recovery, or proof that a revocation racing an in-flight external send never reaches the platform. These are **release gates**, not silently complete features.
