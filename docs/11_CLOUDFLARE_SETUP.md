# Cloudflare setup for Wizard Ops (about 15 minutes, free tier)

Why Cloudflare at all? Right now the bot runs on your laptop. That is fine for testing, but the moment the laptop sleeps, the bot goes quiet. Cloudflare runs the same code 24/7 for free, and it is where the Telegram webhook will point once we stop polling.

## 1. The API token (2 minutes, in your browser)

The token you pasted earlier only covers R2 storage, which is why the deploy failed. We need one that can manage Workers.

1. Open dash.cloudflare.com, go to My Profile, then API Tokens.
2. Create Token, start from the **Edit Cloudflare Workers** template.
3. Keep the account scope as your account. Continue, copy the token.
4. Paste it here in chat. I do the rest from this machine.

That template gives exactly the permissions wrangler needs and nothing else.

## 2. What I run once you paste it (you do nothing here)

I verify the token, then from the `starter/` folder:

```powershell
$env:CLOUDFLARE_API_TOKEN="<your token>"
npx wrangler queues create wizard-ops-tasks
npx wrangler queues create wizard-ops-dead-letter
```

Then I wire the queue names into `wrangler.toml`, set the secrets (bot token, webhook secret, database URL, AI keys — these go into Cloudflare secret storage, never into files), and deploy:

```powershell
npx wrangler deploy
```

You get back a public worker URL like `https://wizard-ops-worker.<you>.workers.dev`.

## 3. Pointing Telegram at it (I do this too)

One API call swaps the bot from laptop polling to the cloud worker:

```powershell
node scripts/set-webhook.cjs https://wizard-ops-worker.<you>.workers.dev/webhooks/telegram
```

From that moment your laptop can be off and the bot still answers. The old polling runner gets retired, and the local setup stays as the development environment.

## 4. The dashboard and Vercel

Your Vercel token is saved and waiting. The dashboard goes to Vercel the moment the worker API is public, since the dashboard needs a public API address to talk to. That happens right after step 3. Nothing for you to do.

## 5. What it costs

Workers free plan covers 100,000 requests a day. Queues free covers 10,000 operations a day. A small community uses a fraction of both. If usage ever outgrows free, the paid Workers plan starts at $5 a month, and we would see it coming in the usage dashboard first.
