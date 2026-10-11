// Cloud loop proof: temp-map a probe chat, send update, verify Neon task+audit, unmap.
const fs = require('fs');
const path = require('path');
const ROOT = 'C:\\Users\\KHALID PC\\Documents\\AI Agents\\Wizard_Ops_Project\\starter';
const env = {};
for (const raw of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
  const line = raw.replace(/\r/g, '');
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
const TENANT = '00000000-0000-0000-0000-000000000001';
const BOT = '8844248980';
const CHAT = '880011';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(env.DATABASE_URL);
  await sql`INSERT INTO telegram_connections (tenant_id, bot_id, chat_id, status) VALUES (${TENANT}, ${BOT}, ${CHAT}, 'active') ON CONFLICT (bot_id, chat_id) DO UPDATE SET status='active', tenant_id=${TENANT}`;
  console.log('probe_chat_mapped=yes');
  const updateId = 771000 + Math.floor(Math.random() * 8000);
  const update = {
    update_id: updateId,
    message: {
      message_id: updateId,
      chat: { id: Number(CHAT) },
      from: { id: 4242 },
      text: 'cloud loop probe: how do I stake?',
    },
  };
  const r = await fetch('https://wizard-ops-worker-production.wizardops.workers.dev/webhooks/telegram', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET,
    },
    body: JSON.stringify(update),
  });
  console.log('webhook_status=' + r.status + ' body=' + (await r.text()).slice(0, 200));
  // Give the queue consumer + cron time to run.
  await sleep(45000);
  const tasks =
    await sql`SELECT state FROM tasks WHERE idempotency_key = ${'tg:' + BOT + ':' + updateId} LIMIT 1`;
  console.log('neon_task_state=' + (tasks[0] && tasks[0].state));
  const audit = await sql`SELECT COUNT(*)::text AS n FROM action_log WHERE tenant_id = ${TENANT}`;
  console.log('neon_audit_rows=' + audit[0].n);
  const usage = await sql`SELECT COUNT(*)::text AS n FROM usage_ledger WHERE tenant_id = ${TENANT}`;
  console.log('neon_usage_rows=' + usage[0].n);
  await sql`DELETE FROM telegram_connections WHERE bot_id = ${BOT} AND chat_id = ${CHAT}`;
  console.log('probe_chat_unmapped=yes');
}
main().catch((e) => console.log('cloudloop_error=' + e.message));
