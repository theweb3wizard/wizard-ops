// Vercel helper: runs `vercel` with the token from .env (never printed).
// Usage: node scripts/vc.cjs <vercel args...> (run from starter/, deploys apps/dashboard)
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const dash = path.join(root, 'apps', 'dashboard');
function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.join(root, '.env'), 'utf8').split('\n')) {
    const line = raw.replace(/\r/g, '');
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}
const env = loadEnv();
const token = env.VERCEL_TOKEN || '';
if (!token) {
  console.log('vc_aborted=no_vercel_token');
  process.exit(1);
}
const args = process.argv.slice(2);
const r = spawnSync('npx', ['vercel', ...args, '--token', token], {
  cwd: dash,
  env: { ...process.env, VERCEL_ORG_ID: '', VERCEL_PROJECT_ID: '' },
  encoding: 'utf8',
  shell: true,
  maxBuffer: 4 * 1024 * 1024,
});
const scrub = (s) =>
  (s || '').replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '[token]');
console.log(scrub(r.stdout || '').slice(-3000));
console.log(scrub(r.stderr || '').slice(-1500));
console.log('vc_exit=' + r.status);
process.exit(r.status ?? 1);
