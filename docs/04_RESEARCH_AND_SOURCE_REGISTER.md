# Research and Source Register

**Reviewed:** 10 October 2026  
Prices, model availability, SDK versions, plan limits, and beta status can change. Check the official pages again when implementing and before launch.

## Model and decision layer

1. **OpenAI API pricing**  
   https://developers.openai.com/api/docs/pricing  
   Current published table lists GPT-6 Luna standard pricing at $0.10 per million input tokens and $0.50 per million output tokens for short context. Long-context and service-tier rates differ. The budget model in this pack uses standard short-context rates and excludes other charges.

2. **OpenAI Decisions API guide**  
   https://developers.openai.com/api/docs/guides/decisions  
   The guide describes typed predicate, choice, and score outputs for classification/routing. As of the review date, the API is public beta and GPT-6 Luna is the only model listed. The guide says input is $0.10 per million tokens with no output-token charge for that endpoint; long-context and regional processing rules may differ.

3. **OpenAI API changelog**  
   https://developers.openai.com/api/docs/changelog  
   Use this to verify release changes, beta status, SDK requirements, and deprecations.

4. **OpenAI Agents SDK guide**  
   https://developers.openai.com/api/docs/guides/agents/sdk  
   Consider only if the custom bounded orchestrator later becomes difficult to maintain. It is not selected as a launch dependency.

5. **Jev documentation**  
   https://jev-ai.org/docs/  
   **Jev pricing**: https://jev-ai.org/pricing/  
   Considered, not selected for initial release. Avoid maintaining a second provider until a demonstrated benefit justifies the integration and operational complexity.

## Infrastructure

6. **Cloudflare Workers pricing**  
   https://developers.cloudflare.com/workers/platform/pricing/  
   The official page currently describes 100,000 requests/day on the free plan and a paid plan with a $5/month minimum; paid usage allowances and CPU limits are listed on the page. Recheck at account setup.

7. **Cloudflare Queues pricing**  
   https://developers.cloudflare.com/queues/platform/pricing/  
   Free plan includes 10,000 operations/day and 24-hour retention. A typical message delivery uses write, read, and delete operations; retries add operations. Paid plan pricing and allowances are listed on the official page.

8. **Neon October 2026 free-plan update**  
   https://neon.com/blog/neon-free-plan-1-gb-per-project  
   Neon announced 1 GB storage per free project and 100 projects on 2 October 2026. Some other Neon documentation pages still showed older 0.5 GB limits at review time. Treat the account dashboard and latest plan page as authoritative.

9. **Neon plan documentation**  
   https://neon.com/docs/introduction/plans  
   Verify compute hours, scale-to-zero, network transfer, storage, and any paid rates before relying on a free deployment.

## Platform, security, evaluation

10. **Telegram Bot API**  
    https://core.telegram.org/bots/api  
    Official Bot API reference. Follow webhook security, update handling, and platform limits documented there.

11. **OWASP — Excessive Agency**  
    https://genai.owasp.org/llmrisk/llm062025-excessive-agency/  
    Useful risk framing for limiting agent authority, tool scope, and side effects.

12. **Anthropic — Building effective agents**  
    https://www.anthropic.com/engineering/building-effective-agents  
    General engineering guidance on choosing the simplest workflow that reliably meets the task.

13. **OpenAI Agents tracing guide**  
    https://openai.github.io/openai-agents-js/guides/tracing/  
    Reference if tracing is added. Avoid indiscriminate logging of private community messages or secrets.

## Cost estimate assumptions

Illustrative model only:
- Classifier: 500 input tokens per monitored message.
- 10% of monitored messages receive a generated reply.
- Each reply: 1,200 input tokens and 250 output tokens.
- Decisions API: $0.10 / 1M input tokens.
- GPT-6 Luna Responses API: $0.10 / 1M input tokens and $0.50 / 1M output tokens.
- Excludes retries, cached-token differences, long-context rates, moderation/media calls, hosting, database, payments, taxes, and operational overhead.

Arithmetic:
- 10,000 messages/month: classifier $0.50 + replies $0.245 = $0.745.
- 50,000 messages/month: classifier $2.50 + replies $1.225 = $3.725.
- 100,000 messages/month: classifier $5.00 + replies $2.45 = $7.45.

These are not measured bills. Add a safety margin and use actual token usage before setting customer prices.
