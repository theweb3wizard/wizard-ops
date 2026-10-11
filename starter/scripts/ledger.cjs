// Shows recent usage-ledger providers/models. Non-secret output only.
// Usage: node scripts/ledger.cjs
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const env = {};
for (const raw of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
  const line = raw.replace(/\r/g, '');
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
async function main() {
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(env.DATABASE_URL);
  const rows =
    await sql`SELECT provider, model, input_tokens, output_tokens, estimated_cost_usd FROM usage_ledger ORDER BY created_at DESC LIMIT 8`;
  for (const r of rows)
    console.log(
      `${r.provider} | ${r.model} | in=${r.input_tokens} out=${r.output_tokens} cost=${r.estimated_cost_usd}`
    );
}
main().catch((e) => console.log('ledger_error=' + e.message));
