# Verification — 0.2 supervised-beta candidate

Local verification on December 29, 2026, using Node.js 24.24.0, npm 11.21.3 and synthetic data.

| Gate | Observed |
|---|---|
| Existing Vitest suite | 70 baseline tests passed |
| New registry/API/transport/Access tests | 35 added; 105 total passing in 17 files |
| TypeScript | Typecheck and backend build pass |
| Dashboard bundle | Typecheck and Vite production build pass |
| Formatting / lint | Prettier and ESLint pass after control-character validator fix |
| Real local browser | Chromium 158 headless, desktop 1440×900, mobile 390×844: actual sign-in, registry navigation, exact preview, stale hold, invalid source, create draft, approve, archive, renewed hold. Isolated viewer empty state. No horizontal overflow in tested viewports; no page errors in main desktop flow. Mobile navigation escape, focus return, menu close after selection; overview and static landing rendered and captured. |
| Production dependency audit | Backend initially reported 3 findings (1 high, 2 moderate); compatible updates to Hono 4.13.28, @hono/node-server 2.2.0, Zod 4.6.7 resolved all. Dashboard production dependencies reported zero. Audit is point-in-time, not a guarantee. |
| HTTP | Local demo health and tenant-scoped registry returned successful responses |
| Secret scan | Targeted pattern scan of changed/staged source found no matching credential strings; not a complete historical secret audit. |

No real users, production bot tokens, secrets, live database credentials, or payment transactions were used. No product, marketing site or infrastructure was deployed or merged. Existing deployment and credentials are untouched.

Reproduce browser smoke after installing both dependency trees:

    cd starter
    npx playwright-core install chromium
    npm run test:browser

Or set `PLAYWRIGHT_EXECUTABLE` to an installed compatible Chromium binary. Browser screenshots are written under gitignored `test-results/`. Use `PLAYWRIGHT_NO_SANDBOX=1` only if running already-isolated local synthetic QA where required.

The unit suites cover half-open expiry, source validation, credential/sensitive prompts, foreign tenant, ambiguous topic and overlapping revisions, stale draft after archive, exact approval mismatch, consent marker gate, no model calls for official answers, single use send, and real generated RSA signature validation against a controlled mock JWKS endpoint.

## Explicitly unverified

Live Neon migration and controls, database isolation across real roles, Cloudflare Access login/redirect configuration, same-origin Workers static asset deployment, Telegram consent flow, production queues/retention, provider quotas, backup/restore and rollback, real multi-isolate races, live provider outage/reconciliation, billing and customer willingness-to-pay. See the [staging gate](SUPERVISED_BETA.md) before enabling any hosted operation. The test suite does not certify sources or eliminate all race windows.
