// Local-only, no provider, no database bill, no network transmission of answers.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { createApi } from '../dist/apps/worker/src/api.js';
import { InMemoryStore } from '../dist/packages/db/src/store.js';
import { PlaybookStore } from '../dist/packages/knowledge/src/playbook.js';
import { ApprovalStore } from '../dist/packages/policy/src/approvals.js';
import { AuditLog } from '../dist/packages/observability/src/audit.js';
import { UsageLedger } from '../dist/packages/observability/src/usage.js';
import { SwitchState } from '../dist/packages/policy/src/switches.js';
import { MembershipStore } from '../dist/packages/policy/src/memberships.js';

const port = Number(process.env.DEMO_PORT || 8787);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid DEMO_PORT');
const store = new InMemoryStore();
const playbooks = new PlaybookStore();
const approvals = new ApprovalStore();
const audit = new AuditLog();
const usage = new UsageLedger();
const switches = new SwitchState();
const members = new MembershipStore();
const tenantId = 'demo';
const now = Date.now();
const day = 86400000;
const seed = (title, topic, revision, answer, aliases, effectiveAt, expiresAt) => {
  const e = playbooks.create({
    tenantId,
    title,
    content: answer,
    category: 'official',
    createdBy: 'synthetic-fixture',
    officialFact: {
      topic,
      revision,
      aliases,
      sourceUrl: 'https://example.com/fictional-protocol-guide',
      effectiveAt,
      expiresAt,
    },
  });
  return e;
};
let e = seed(
  'Fictional protocol — staking migration',
  'staking-migration',
  1,
  'Use the official migration instructions in the verified guide. The fictional migration window is open. This is synthetic training content, not a live protocol.',
  ['staking migration', 'migration instructions'],
  now - day,
  now + 14 * day
);
playbooks.approve(tenantId, e.id, 'demo-owner');
e = seed(
  'Fictional protocol — bridge cutover',
  'bridge-cutover',
  1,
  'An example bridge is unavailable during the scheduled upgrade. This is synthetic training content.',
  ['bridge cutover', 'bridge status'],
  now - 10 * day,
  now - day
);
playbooks.approve(tenantId, e.id, 'demo-owner', now - 2 * day);
seed(
  'Fictional protocol — future migration revision',
  'staking-migration',
  2,
  'Fictional migration is over. Review the updated official guide. Synthetic training content.',
  ['staking migration', 'migration instructions'],
  now + 14 * day,
  now + 30 * day
);
const app = new Hono();
app.route('/api', createApi({ store, playbooks, approvals, audit, usage, switches, members }));
app.get('/health', (c) => c.json({ ok: true, mode: 'local-synthetic', noNetworkDelivery: true }));
app.use('/assets/*', serveStatic({ root: './apps/dashboard/dist' }));
app.get('/', serveStatic({ path: './apps/dashboard/dist/index.html' }));
serve({
  hostname: '127.0.0.1',
  port,
  fetch: (req) => app.fetch(req, { APP_ENV: 'development', MOCK_AI: 'true' }),
});
console.log('Wizard Ops local demo: http://127.0.0.1:' + port + ' — dev-demo-owner-demo');
console.log('Synthetic examples only. Closing the process discards edits.');
