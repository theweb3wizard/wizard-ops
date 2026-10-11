// Applies starter/migrations/*.sql in order to Neon. Prints tables only, never secrets.
// Usage: node scripts/migrate.cjs (reads .env DATABASE_URL)
const fs = require('fs');
const path = require('path');
const { neon } = require('@neondatabase/serverless');

function loadEnv(p) {
  const env = {};
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

async function main() {
  const root = path.join(__dirname, '..');
  const env = loadEnv(path.join(root, '.env'));
  if (!env.DATABASE_URL) {
    console.log('migrate_aborted=no_database_url');
    return;
  }
  const sql = neon(env.DATABASE_URL);
  const dir = path.join(root, 'migrations');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const f of files) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const statements = text
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('-- Initial') && s !== '--');
    try {
      for (const stmt of statements) {
        const clean = stmt.replace(/--[^\n]*/g, '').trim();
        if (!clean) continue;
        await sql.query(clean);
      }
      console.log('migrated=' + f);
    } catch (e) {
      console.log('migrate_failed=' + f + ' msg=' + String(e && e.message).slice(0, 300));
      return;
    }
  }
  const tables = await sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
  console.log('tables=' + JSON.stringify(tables.map((t) => t.tablename)));
}
main().catch((e) => console.log('migrate_error=' + e.message));
