// Runs the live-Neon test with DATABASE_URL loaded from starter/.env (never printed).
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
let url = '';
for (const line of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
  const m = line.match(/^DATABASE_URL=(.*)$/);
  if (m && m[1].trim()) url = m[1].trim();
}
if (!url) {
  console.log('test_live_aborted=no_database_url');
  process.exit(0);
}
const r = spawnSync('npx', ['vitest', 'run', 'tests/liveNeon.test.ts'], {
  cwd: root,
  env: { ...process.env, DATABASE_URL: url },
  stdio: 'inherit',
  shell: true,
});
process.exit(r.status ?? 1);
