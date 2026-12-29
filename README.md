# Wizard Ops — Web3 Support Assurance

**Keep protocol support answers current, verifiable and human-approved during launches, migrations, upgrades and incidents.**

Wizard Ops is open-source support change-control software by [The Web3 Wizard](https://theweb3wizard.xyz/), an AI-native Web3 product studio. It is intended for protocol teams, wallet providers, infrastructure operators and community-management agencies that need to explain sensitive changes accurately, without entrusting a language model with the authority to invent answers or publish them.

> **Release status:** 0.2 supervised-beta candidate. The credential-free local demo is runnable today; hosted customer-data and Telegram delivery require the staging release gate below. No claims of production adoption, audited security, guaranteed uptime or financial advice are made.

## Why it exists

An incorrect token migration address, stale staking instruction, or conflicting incident announcement can expose members to scams and send support teams back into firefighting. An ordinary FAQ bot may be helpful when nothing changes; at a protocol cutover, the right answer is sometimes to say nothing until an authorized person verifies it.

Wizard Ops models **official answers as immutable, time-bound revisions**. It deterministically matches phrases to a topic, checks that exactly one approved revision is valid now, and returns the precise answer and its source. A human reviews the answer before any allowed delivery. There is no LLM call on this supervised official-answer path.

| Need | Wizard Ops behavior |
| --- | --- |
| Track changing knowledge | Topic, revision, source URL, effective UTC time, mandatory expiry, immutable answer |
| Unknown or contradictory guidance | No response generated; task escalates/holds rather than guessing |
| Approval | Owner/admin approves each revision; official answer proposals require second, per-message review |
| Stale approvals | Re-check current revision and exact answer immediately before sending |
| Auditor visibility | Tenant-scoped policy outcomes, approval trail and evidence in proposed arguments |
| Low overhead | No paid model required for the official-answer path; local demo needs no credentials |

## Run the safe local demo

Requirements: Node.js **22.12+** and npm. Run:

    git clone https://github.com/theweb3wizard/wizard-ops.git
    cd wizard-ops/starter
    npm ci
    npm ci --prefix apps/dashboard
    npm run demo

Open **http://127.0.0.1:8787**. Sign in with the documented synthetic-only development credential:

    dev-demo-owner-demo

Select **Official answer registry** in the sidebar. Try the fictional questions "Where are the migration instructions?" and "What is the bridge status?". The first is ready for review; the second is held because its revision expired. Create a new synthetic revision, approve it, preview it, then archive it and preview again.

The local server listens only on loopback. It uses in-memory synthetic examples and does **not** send any messages or call models. Local edits disappear on restart. Do not enter actual customer messages, wallets, secrets or personal data.

## What is implemented

- Deterministic support assurance core: source URL validation, explicit aliases, half-open validity windows, revision uniqueness, conflicting-topic/overlapping-revision hold, sensitive query hold, before-send evidence revalidation.
- Tenant-scoped registry, preview, version approval and archive API and responsive manager dashboard.
- Version metadata and pause-state migration for Neon PostgreSQL.
- Cloudflare Access signed-JWT verification (issuer, audience, signature, expiry, pinned subject-to-tenant-role mapping). Auth configuration and browser-protected deployment still need staging verification.
- Consent-gated Telegram intake, draft-first workflow and single-use exact-argument delivery controls. Disabled by default in hosted mode and no unapproved automatic ban/mute/financial action.
- Local-only synthetic demo and automated tests.

Existing legacy mock/support workflows remain as testable source. The old live polling script is disabled because the prior architecture relied on developer sessions and auto-mapped unknown chats. See [SAFE deployment](docs/SUPERVISED_BETA.md).

## Build and validation

    cd starter
    npm test
    npm run typecheck
    npm run build
    npm run lint
    npm run format:check
    npm --prefix apps/dashboard run build

CI is configured at the repository root. Read [release verification](docs/RELEASE_VERIFICATION.md) for exact checks and remaining limits. The local deterministic tests are not a substitute for a live infrastructure drill or independent security review.

## Repository map

- [starter/packages/knowledge/src/assurance.ts](starter/packages/knowledge/src/assurance.ts) — deterministic registry validation, resolution and evidence checks.
- [starter/packages/workflows/src/processor.ts](starter/packages/workflows/src/processor.ts) — supervised incoming request decision.
- [starter/packages/workflows/src/watcher.ts](starter/packages/workflows/src/watcher.ts) — fresh evidence and approval before delivery.
- [starter/apps/worker/src/api.ts](starter/apps/worker/src/api.ts) — tenant-scoped API.
- [starter/apps/dashboard](starter/apps/dashboard/) — React manager console, including the official answer registry.
- [starter/migrations](starter/migrations/) — additive schema migrations, not automatically applied on deployment.
- [starter/tests](starter/tests/) — executable tests.
- [docs/SUPERVISED_BETA.md](docs/SUPERVISED_BETA.md) — runbook, scope, setup and limitations.
- [docs/PRODUCT.md](docs/PRODUCT.md) — target problem, tradeoffs, commercial pilot experiment and FAQs.

## Frequently asked questions

**Is Wizard Ops an AI moderation bot?** The supervised release focuses on official answer assurance and incident/migration support. It uses deterministic phrase resolution for exact approved text, refuses uncertain cases and does not automatically moderate users.

**Does it require a paid API key?** No for the local demo and official-answer resolution. Cloudflare/Neon hosted limits, managed login, Telegram and deployment costs depend on your selected infrastructure.

**Can the bot approve its own replies?** No. The current official-answer path requires a permitted human to approve the exact proposed message. The source, expiry and revision are rechecked before an attempted send. The model is not a signing or financial authority.

**Does it certify that a URL is safe or an on-chain address is correct?** No. It checks URL shape and metadata; humans must verify the authentic protocol source. It never executes wallet transactions.

**Can I deploy it to customers now?** Run the local demo and tests; then follow the staging gate. Do not expose dev credentials or enable live Telegram before privacy, identity, managed deployment, database and rollback drills pass.

## Author, contribution and license

Created by [Khalid Murtala / The Web3 Wizard](https://github.com/theweb3wizard). Learn about the studio's [Web3 engineering services](https://theweb3wizard.xyz/) and its [Spellbook developer tools](https://spellbook.theweb3wizard.xyz/).

Community contributions are welcome. See [CONTRIBUTING](CONTRIBUTING.md), [SECURITY](SECURITY.md) and the [MIT license](LICENSE). Third-party dependencies retain their respective licenses.
