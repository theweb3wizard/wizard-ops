# Decision Register

| ID | Decision | Rationale | Revisit when |
|---|---|---|---|
| D-01 | Telegram first | Reduce platform scope and validate one workflow | Telegram pilot meets success criteria |
| D-02 | All operational categories represented, autonomy gated | Product feels coherent without granting risky authority | Pilot usage proves some categories are unnecessary or need separation |
| D-03 | TypeScript | Shared types across worker, integrations, policy, dashboard | A measured technical limitation appears |
| D-04 | Cloudflare Workers + Queues | Low-cost serverless entry and asynchronous event handling | Queue limits, CPU limits, or deployment needs become a bottleneck |
| D-05 | Neon PostgreSQL | Relational data and transactional task state | Actual performance or operational requirements justify a move |
| D-06 | GPT-6 Luna Responses API for drafts | Published standard token pricing and one primary provider | Evaluations show a task-specific model offers meaningful quality/cost benefit |
| D-07 | Decisions API for narrow classification with fallback | Typed, fast decision outputs; endpoint is beta | API changes, access problems, or fallback benchmarks are better |
| D-08 | No external agent framework initially | Custom bounded workflow is easier to constrain and inspect | Workflow complexity creates demonstrated maintenance cost |
| D-09 | PostgreSQL full-text search first | Simpler than adding embeddings/vector storage prematurely | Retrieval evaluation demonstrates keyword search is insufficient |
| D-10 | Human approval for punitive moderation and durable policy changes | Reduce harm from false positives and prompt injection | Only expand after repeatable evidence and clear rollback paths |
| D-11 | Paid beta with explicit usage limits | Prevent unlimited-cost exposure and measure unit economics | Customer evidence supports a different plan |
| D-12 | Correction-to-Competence Loop as differentiator hypothesis | Concrete product learning loop | Customer interviews and repeated-task metrics validate or reject it |
| D-13 | Dev-session stub for local API auth; managed provider required before staging/pilot | Unblocks local pilot operation without rolling own passwords; stub refuses non-development | Owner selects managed auth (Auth0/Clerk/Cloudflare Access…); stub replaced at API boundary |
