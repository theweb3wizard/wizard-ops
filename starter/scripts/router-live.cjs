// Live router smoke test: real Groq/Gemini keys, synthetic prompts only.
// Prints models, intents, latencies, schema validity. Never prints keys or bodies.
const fs = require('fs');
const path = require('path');
const ROOT = 'C:\\Users\\KHALID PC\\Documents\\AI Agents\\Wizard_Ops_Project\\starter';
function loadEnv() {
  const env = {};
  for (const raw of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const line = raw.replace(/\r/g, '');
    const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}
async function main() {
  const env = loadEnv();
  const dist = (p) => require(path.join(ROOT, 'dist', p));
  const { createRouterFromEnv } = dist('packages/models/src/router.js');
  const { UsageLedger } = dist('packages/observability/src/usage.js');
  const usage = new UsageLedger();
  const router = createRouterFromEnv(
    {
      MODEL_ROUTER: 'multi',
      GROQ_API_KEY: env.GROQ_API_KEY,
      GEMINI_API_KEY: env.GEMINI_API_KEY,
      ROUTER_CLASSIFY_CHAIN: 'openai/gpt-oss-20b',
      ROUTER_DRAFT_CHAIN: 'gemini-2.5-flash-lite',
      ROUTER_ALLOW_AUTO_ROUTER: 'false',
    },
    usage
  );
  if (!router) {
    console.log('router_smoke=not_built');
    return;
  }
  const t0 = Date.now();
  const cls = await router.classifier.classify({
    tenantId: 'smoke',
    taskId: 'smoke-1',
    messageText: 'Hello, how do I stake tokens?',
    ruleSummaries: [],
  });
  console.log(
    'classify_model=' +
      cls.modelVersion +
      ' intent=' +
      cls.intent +
      ' escalate=' +
      cls.shouldEscalate +
      ' ms=' +
      (Date.now() - t0)
  );
  const t1 = Date.now();
  const drf = await router.drafter.draft({
    approvedKnowledge: [
      { title: 'Staking', content: 'Stake via the official dashboard.', sourceId: 'kb-smoke' },
    ],
    recentRelevantContext: [],
    userMessage: 'How do I stake?',
    responseStyle: 'clear',
    tenantId: 'smoke',
    taskId: 'smoke-2',
  });
  console.log(
    'draft_cited=' +
      JSON.stringify(drf.citedKnowledgeIds) +
      ' uncertainty=' +
      drf.uncertainty +
      ' ms=' +
      (Date.now() - t1)
  );
  console.log('router_smoke=pass');
}
main().catch((e) => console.log('router_smoke_fail=' + String(e.message).slice(0, 300)));
