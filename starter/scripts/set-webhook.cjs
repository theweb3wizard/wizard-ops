// Sets the Telegram webhook to the Cloudflare worker. Prints result facts only.
const fs = require('fs');
const env = {};
for (const raw of fs
  .readFileSync('C:\\Users\\KHALID PC\\Documents\\AI Agents\\Wizard_Ops_Project\\starter\\.env', 'utf8')
  .split('\n')) {
  const line = raw.replace(/\r/g, '');
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
async function main() {
  const url = 'https://wizard-ops-worker-production.wizardops.workers.dev/webhooks/telegram';
  const params = new URLSearchParams({
    url,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    drop_pending_updates: 'false',
    max_connections: '20',
  });
  const r = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setWebhook?${params.toString()}`
  );
  const j = await r.json();
  console.log('webhook_set=' + j.ok + ' desc=' + (j.description || ''));
  const info = await (
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getWebhookInfo`)
  ).json();
  console.log('webhook_url=' + (info.result && info.result.url));
  console.log('pending=' + (info.result && info.result.pending_update_count));
}
main().catch((e) => console.log('webhook_error=' + e.message));
