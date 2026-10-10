# Wizard Ops FAQ

Short answers to the questions people actually ask about this project.

## What does the bot do?

It handles repetitive Telegram community work. Answers common questions from approved notes. Greets new members. Spots possible rule breaking for a moderator to review. Drafts replies for humans to approve. Summarizes activity.

## What does it refuse to do?

Ban, mute, kick, delete, announce, or change settings on its own. Those always need a human approval. Change billing, keys, or ownership? Never the bot. Only an operator.

## Where do its answers come from?

Only from notes your team wrote and approved, for your community specifically. If no approved note covers the question, it says it does not know and escalates. It does not invent project facts.

## Does it cost money to run?

The code is built for free tiers. Cloudflare, Neon, Groq, and Gemini all have free allowances that cover a small community. Paid models were deliberately left out. There is no official pricing yet because real usage has not been measured.

## Why three AI providers instead of one?

No single free tier carries a whole community alone. Groq classifies (fast, strict JSON). Gemini drafts (big daily allowance). OpenRouter free models cover overflow. If all fail, the bot hands to a human. The full reasoning is in `docs/10_MODEL_ROUTING_RESEARCH.md`.

## What data is stored?

Tasks, updates, approved knowledge, approvals, audit records, usage. Message text is kept minimal and only as needed for the current task. Retention windows and deletion are documented in `docs/09_THREAT_MODEL_AND_OPERATIONS.md`. One community's data is never visible to another.

## What happens when something goes wrong?

The bot fails toward safety. Provider down? It escalates instead of guessing. Budget hit? AI work pauses with a visible warning. Something looks off? Pause the whole thing from the dashboard. Every action is audit logged so you can see what happened.

## Is it production ready?

Not yet. It works end to end against real Telegram and a real database, and the test suite is green. Before real communities: managed login, cloud hosting drills, provider re-verification, and a supervised pilot. The honest list is in `starter/SECURITY_REVIEW.md`.

## Can I use it for my community?

That is the plan, but not today. The pilot will start with a few communities once the blockers above clear. If that sounds like you, the onboarding flow is described in `docs/Wizard_Ops_User_Flows_and_Interactions.md`.
