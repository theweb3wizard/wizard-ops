// Archives e2e probe entries from the pilot tenant. Prints counts only.
const { neon } = require('@neondatabase/serverless');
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
  const sql = neon(env.DATABASE_URL);
  const rows = await sql`UPDATE playbook_entries SET status = 'archived', updated_at = now()
    WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND title = 'e2e probe note' RETURNING id`;
  console.log('probe_entries_archived=' + rows.length);
  const left =
    await sql`SELECT COUNT(*)::text AS n FROM playbook_entries WHERE tenant_id = '00000000-0000-0000-0000-000000000001' AND status = 'approved'`;
  console.log('pilot_approved_remaining=' + left[0].n);
}
main().catch((e) => console.log('cleanup_error=' + e.message));
