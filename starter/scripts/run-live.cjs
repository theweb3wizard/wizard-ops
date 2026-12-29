// Legacy polling is disabled in the supervised release. It auto-mapped unknown chats
// and used developer credentials on a live database. Preserve it for historical review only.
// Run npm run demo for the no-data local experience; follow the staged deployment guide
// for consent-gated Telegram/Cloudflare Access with the official-answer workflow.
console.error('Legacy polling disabled. Use npm run demo or follow docs/SUPERVISED_BETA.md.');
process.exitCode = 1;
