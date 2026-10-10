import { describe, expect, it } from 'vitest';
import app, { __phase1 } from '../apps/worker/src/index.js';

const ENV = {
  TELEGRAM_WEBHOOK_SECRET: 's3cret-ok!',
  TELEGRAM_BOT_ID: 'bot-1',
  APP_ENV: 'development',
  MOCK_AI: 'true',
};

function post(body: unknown, secret = 's3cret-ok!') {
  return app.request(
    '/webhooks/telegram',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(body),
    },
    ENV
  );
}

describe('phase 1 webhook gate', () => {
  it('rejects invalid secret, invalid json, invalid update', async () => {
    __phase1.store.addConnection({ tenantId: 't-http', botId: 'bot-1', chatId: '5001', status: 'active' });

    const unauth = await post({ update_id: 1 }, 'wrong');
    expect(unauth.status).toBe(401);

    const badJson = await app.request(
      '/webhooks/telegram',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 's3cret-ok!' },
        body: 'not-json{',
      },
      ENV
    );
    expect(badJson.status).toBe(400);

    const invalid = await post({ update_id: -5 });
    expect(invalid.status).toBe(400);
  });

  it('dedupes duplicate updates across HTTP retries', async () => {
    __phase1.store.addConnection({ tenantId: 't-http', botId: 'bot-1', chatId: '5002', status: 'active' });
    const body = {
      update_id: 7001,
      message: { message_id: 7001, chat: { id: 5002 }, from: { id: 9 }, text: 'hello' },
    };
    const before = __phase1.store.count().tasks;
    const r1 = await post(body);
    expect(r1.status).toBe(200);
    const j1 = (await r1.json()) as { taskId?: string; duplicate?: boolean };
    expect(j1.taskId).toBeTruthy();

    const r2 = await post(body);
    expect(r2.status).toBe(200);
    const j2 = (await r2.json()) as { duplicate?: boolean };
    expect(j2.duplicate).toBe(true);
    expect(__phase1.store.count().tasks).toBe(before + 1);
  });

  it('health reports mock mode without leaking secrets', async () => {
    const res = await app.request('/health', {}, ENV);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.mode).toBe('mock');
    expect(JSON.stringify(body)).not.toContain('s3cret');
  });
});
