# Wizard Ops

An AI assistant that helps small Web3 communities handle the repetitive parts of running a Telegram group. Answering the same questions. Greeting new members. Flagging things a moderator should look at. Writing the weekly summary nobody has time to write.

The boring work that eats a community manager's day. That is the whole job description.

## Why this exists

Running a Telegram community looks simple from the outside. Inside, it is the same ten questions every day, new members joining at odd hours, spam showing up at worse hours, and important messages getting buried before anyone with answers sees them.

Most bots try to fix this by being clever. Wizard Ops tries something simpler. It only answers from notes your team has approved. When it does not know something, it says so and hands it to a human. Anything serious, like removing someone or announcing something officially, always waits for a person to approve it first.

I am still building this out, so treat everything here as a working pilot, not a finished product.

## How it works

Three pieces do all the work:

1. **Telegram** is where your members already are. The bot reads messages there and replies there.
2. **Cloudflare** runs the code. No server to babysit.
3. **Neon** (Postgres) remembers everything. Tasks, approved answers, approvals, usage.

A message comes in. The worker checks which community it belongs to and whether that community is paused. It saves the message once (duplicates get ignored, Telegram retries a lot). A small task pipeline classifies it, looks up your approved notes, and drafts a reply. Then code, not the AI, decides what happens next. Low risk reply that your team enabled? It sends. Anything else? It becomes a draft or an approval waiting in the dashboard.

The AI proposes. The code disposes. That separation is the most important design decision in this repo.

## The dashboard

A web console for the team. Connect a community. Write and approve the notes the bot is allowed to use. Review drafts. Approve or reject the serious actions. See what the bot did, what it cost, and pause everything with one button.

## The AI side (costs nothing)

There is no paid model bill here. Out of the box the bot runs on a deterministic mock brain, which sounds unimpressive until you realize what it buys you. Every test runs free. Every behavior is repeatable. Nothing invents facts.

When you want real language understanding, there is a free model router instead of one expensive provider:

- **Groq (`gpt-oss-20b`)** classifies incoming messages. Small, fast, and strict about returning valid JSON, which is all classification needs.
- **Gemini Flash-Lite** writes the drafts. Big daily free allowance, huge context window, so your notes fit easily.
- **OpenRouter free models** are the overflow lane. Useful, but the free roster changes without warning and the daily limit is shared, so they back up the first two instead of leading.
- **Mock plus human handoff** is the floor. If every model is down or rate limited, the bot escalates to a person. It never guesses.

Why not OpenRouter for everything? I looked into it properly (see `docs/10_MODEL_ROUTING_RESEARCH.md`). The free tier gives one shared bucket of about 50 requests a day, failed requests burn quota too, and models rotate in and out. That is fine as a spare tire. It is not an engine. Groq and Gemini each give their own much larger daily allowances, so splitting the work across them holds up under real traffic.

Set `MODEL_ROUTER=multi` and add the free keys to turn it on. Details are in `starter/README.md`.

## Current status

Working local pilot. The bot polls Telegram, processes messages through the full pipeline against a real Neon database, drafts from approved knowledge, and sends only what a manager approves. 70 unit tests plus a live database integration test, all passing.

Not done yet: 24/7 cloud hosting (it runs on my machine for now), a managed login provider (development tokens only), and a supervised pilot with real communities. The full picture, including what is blocked and why, lives in `docs/08_PROGRESS_AND_HANDOFF.md`.

## Run it yourself

You need free accounts for Telegram (a bot from BotFather), Neon (a Postgres project), and optionally Groq plus Google AI Studio for the real AI brain. Everything has a free tier.

```powershell
cd starter
Copy-Item .env.example .env
# fill in TELEGRAM_BOT_TOKEN, DATABASE_URL, and whichever AI keys you have
npm install
node scripts/migrate.cjs
node scripts/run-live.cjs
```

Then open Telegram and message your bot. In another terminal, `cd apps/dashboard && npm install && npm run dev` for the console.

Full setup, environment tables, and commands are in `starter/README.md`.

## Repo map

- `starter/` is the product. Worker, packages, dashboard, migrations, tests, scripts.
- `docs/` holds the decisions behind the code. Product choices, technical blueprint, build order, handoffs, threat model, model research. Start with `docs/06_DECISION_REGISTER.md` if you want the short version.
- `starter/tests/` holds the proof. Policy gates, tenant isolation, idempotency, grounding, budgets, evals.

## A note on safety

This bot can talk to your members, so it is built paranoid. Unknown actions are denied by default. Punitive actions need a named human approval that expires. Every community's data is strictly separated. Secrets live in environment variables and secret storage, never in code (this repo has been scanned, and there are none here). The prelaunch security review is at `starter/SECURITY_REVIEW.md`, including the blockers I have not cleared yet. I would rather list them than pretend they do not exist.

## FAQ

Short answers live in `docs/FAQ.md`.
