import { describe, expect, it } from 'vitest';
import { InMemoryStore } from '../packages/db/src/store.js';
import { FlakyQueue, InMemoryQueue } from '../packages/queue/src/queue.js';
import { createMemorySink } from '../packages/observability/src/events.js';
import { intakeUpdate, sweepReceived } from '../packages/workflows/src/intake.js';

const BOT = 'bot-1';
const TENANT = 'tenant-1';
const CHAT = '1001';

function seeded() {
  const store = new InMemoryStore();
  store.addConnection({ tenantId: TENANT, botId: BOT, chatId: CHAT, status: 'active' });
  return store;
}

function msg(updateId: number, text = 'How do I stake?') {
  return {
    update_id: updateId,
    message: { message_id: updateId, chat: { id: Number(CHAT) }, from: { id: 42 }, text },
  };
}

describe('phase 1 durable intake', () => {
  it('persists + enqueues, duplicates do not create new tasks', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const deps = { store, queue, sink, botId: BOT, now: () => 1000 };

    const first = await intakeUpdate(msg(1), deps);
    expect(first.accepted).toBe(true);
    if (!first.accepted) return;
    expect(first.duplicate).toBe(false);
    expect(first.taskId).toBeTruthy();
    expect(queue.depth).toBe(1);
    expect(store.count()).toEqual({ updates: 1, tasks: 1 });

    const dup = await intakeUpdate(msg(1), deps);
    expect(dup.accepted).toBe(true);
    if (!dup.accepted) return;
    expect(dup.duplicate).toBe(true);
    expect(dup.taskId).toBeNull();
    expect(store.count()).toEqual({ updates: 1, tasks: 1 });
    expect(queue.depth).toBe(1);
  });

  it('accepts out-of-order update_ids as distinct tasks', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const deps = { store, queue, sink, botId: BOT, now: () => 1000 };
    const a = await intakeUpdate(msg(9), deps);
    const b = await intakeUpdate(msg(3), deps);
    if (!a.accepted || !b.accepted) throw new Error('not accepted');
    expect(a.taskId).not.toBe(b.taskId);
    expect(store.count()).toEqual({ updates: 2, tasks: 2 });
  });

  it('queue failure defers enqueue; sweeper recovers without duplicating tasks', async () => {
    const store = seeded();
    const queue = new FlakyQueue(1);
    const sink = createMemorySink();
    const r1 = await intakeUpdate(msg(5), { store, queue, sink, botId: BOT, now: () => 1000 });
    if (!r1.accepted || !r1.taskId) throw new Error('not accepted');
    expect(store.getTask(r1.taskId)?.state).toBe('received');

    const swept = await sweepReceived(store, queue, sink, 2000);
    expect(swept.published).toBe(1);
    expect(store.getTask(r1.taskId)?.state).toBe('queued');
    expect(store.count().tasks).toBe(1);
  });

  it('ignores bot-authored, unsupported, unmapped, paused safely', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const deps = { store, queue, sink, botId: BOT, now: () => 1000 };

    const botMsg = {
      update_id: 11,
      message: { message_id: 11, chat: { id: 1001 }, from: { id: 7, is_bot: true }, text: 'hi' },
    };
    expect(((await intakeUpdate(botMsg, deps)) as { taskId: null }).taskId).toBeNull();

    const unsupported = { update_id: 12 };
    expect(((await intakeUpdate(unsupported, deps)) as { taskId: null }).taskId).toBeNull();

    const unmapped = msg(13);
    expect(
      ((await intakeUpdate(unmapped, { ...deps, botId: 'other-bot' })) as { taskId: null }).taskId
    ).toBeNull();

    store.addConnection({ tenantId: 't2', botId: BOT, chatId: '9999', status: 'paused' });
    const pausedMsg = {
      update_id: 14,
      message: { message_id: 14, chat: { id: 9999 }, from: { id: 42 }, text: 'hello' },
    };
    expect(((await intakeUpdate(pausedMsg, deps)) as { taskId: null }).taskId).toBeNull();

    expect(store.count()).toEqual({ updates: 0, tasks: 0 });
    expect(queue.depth).toBe(0);
  });

  it('claim/lease prevents concurrent processing; expiry releases; retries dead-letter', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const r = await intakeUpdate(msg(21), { store, queue, sink, botId: BOT, now: () => 1000 });
    if (!r.accepted || !r.taskId) throw new Error('not accepted');

    const claimed = store.claimTask(r.taskId, 'worker-a', 1500);
    expect(claimed?.state).toBe('processing');
    expect(store.claimTask(r.taskId, 'worker-b', 1500)).toBeNull();

    // Lease expiry releases back to queued.
    const swept = store.sweep(1500 + 60_000 + 1);
    expect(swept.leaseReleased).toBe(1);
    expect(store.getTask(r.taskId)?.state).toBe('queued');

    // Exhaust retries -> failed (dead-letter visible).
    // Cycle: processing -> retry_wait -> (sweep) -> queued -> processing ...
    let clock = 200000;
    for (let i = 0; i < 5; i++) {
      const t = store.getTask(r.taskId);
      if (t?.state === 'queued') store.claimTask(r.taskId, 'worker-a', clock);
      store.scheduleRetry(r.taskId, clock, 'transient');
      const after = store.getTask(r.taskId);
      if (after?.state === 'retry_wait' && after.nextAttemptAt !== null) {
        clock = after.nextAttemptAt + 1;
        store.sweep(clock);
      }
    }
    expect(store.getTask(r.taskId)?.state).toBe('failed');
    expect(store.listFailed().length).toBe(1);
  });

  it('rejects illegal state transitions', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    const r = await intakeUpdate(msg(31), { store, queue, sink, botId: BOT, now: () => 1000 });
    if (!r.accepted || !r.taskId) throw new Error('not accepted');
    expect(() => store.transitionTask(r.taskId as string, 'completed', 1000)).toThrow();
  });

  it('lifecycle events never contain message text or secrets', async () => {
    const store = seeded();
    const queue = new InMemoryQueue();
    const sink = createMemorySink();
    await intakeUpdate(msg(41, 'my secret password hunter2'), {
      store,
      queue,
      sink,
      botId: BOT,
      now: () => 1000,
    });
    const blob = JSON.stringify(sink.events);
    expect(blob).not.toContain('hunter2');
    expect(blob).not.toContain('secret');
  });
});
