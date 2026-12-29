# Contributing

Thanks for helping improve Wizard Ops. Keep changes small, testable and honest.

1. Fork the repository. Open a discussion or issue first for changes to authorization, privacy, schema or delivery behavior.
2. Use Node 22.12+; from `starter/`, run `npm ci` and `npm ci --prefix apps/dashboard`.
3. Make changes in a feature branch. Use synthetic fixtures only; never include credentials, real Telegram messages, wallet material, production DB records or private customer information.
4. Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run build` and `npm --prefix apps/dashboard run build`.
5. Add tests for invalid/expired/revoked facts, tenant isolation, permission changes, send failures and regression cases when applicable.
6. Explain changed behavior, evidence from tests, known limitations and migration instructions in the PR. If a test was skipped, say why.

No contribution may enable fake human engagement, collect public Telegram chat datasets, bypass permissions, solicit wallet secrets, ship automatically punitive actions or represent this tool as a formal audit. Contributions are licensed under MIT; dependencies retain their own copyright/license.

For security issues follow [SECURITY.md](SECURITY.md), not a public reproduction of sensitive details.
