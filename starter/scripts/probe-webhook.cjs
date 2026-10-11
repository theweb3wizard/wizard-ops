// Probes the production webhook: valid-secret synthetic update + wrong-secret rejection.
// Prints statuses and bodies only (bodies contain no secrets).
const fs = require('fs');
const env = {};
for (const raw of fs
  .readFileSync('C:\\Users\\KHALID PC\\Documents\\AI Agents\\Wizard_Ops_Project\\starter\\.env', 'utf8')
  .split('\n')) {
  const line = raw.replace(/\r/g, '');
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
const URL = 'https://wizard-ops-worker-production.wizardops.workers.dev/webhooks/telegram';
async function main() {
  const update = {
    update_id: 770001,
    message: { message_id: 770001, chat: { id: 880011 }, from: { id: 4242 }, text: 'probe from cloud path' },
  };
  const good = await fetch(URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET,
    },
    body: JSON.stringify(update),
  });
  console.log('valid_secret_status=' + good.status + ' body=' + (await good.text()).slice(0, 200));
  const bad = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
    body: JSON.stringify(update),
  });
  console.log('wrong_secret_status=' + bad.status + ' body=' + (await bad.text()).slice(0, 200));
}
main().catch((e) => console.log('probe_error=' + e.message));
