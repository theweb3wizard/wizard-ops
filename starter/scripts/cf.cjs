// Cloudflare helper: runs wrangler with API token from .env (never printed).
// Usage: node scripts/cf.cjs <wrangler args...> | node scripts/cf.cjs secret NAME <ENVKEY> [--env production]
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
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
const childEnv = {
  ...process.env,
  CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN || '',
  CLOUDFLARE_ACCOUNT_ID: env.CLOUDFLARE_ACCOUNT_ID || '',
};

const [, , cmd, ...rest] = process.argv;
if (cmd === 'secret') {
  const [name, envKey, envFlag, envName] = rest;
  const value = env[envKey || name] || '';
  if (!value) {
    console.log('cf_secret_aborted=empty_value');
    process.exit(1);
  }
  const args = ['wrangler', 'secret', 'put', name];
  if (envFlag === '--env' && envName) args.push('--env', envName);
  const r = spawnSync('npx', args, {
    cwd: root,
    env: childEnv,
    input: value + '\n',
    encoding: 'utf8',
    shell: true,
  });
  console.log((r.stdout || '').slice(-800));
  console.log('cf_secret_exit=' + r.status);
  process.exit(r.status ?? 1);
}

const r = spawnSync('npx', ['wrangler', cmd, ...rest], {
  cwd: root,
  env: childEnv,
  encoding: 'utf8',
  shell: true,
  maxBuffer: 4 * 1024 * 1024,
});
console.log((r.stdout || '').slice(-3000));
console.log((r.stderr || '').slice(-1500));
console.log('cf_exit=' + r.status);
process.exit(r.status ?? 1);
