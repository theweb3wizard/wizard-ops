import { normalizeUpdate, TelegramUpdateSchema } from '../../validation/src/schemas.js';
import { hashPayload } from '../../db/src/store.js';
import type { TaskStorePort } from '../../db/src/ports.js';
import type { QueueProducer } from '../../queue/src/queue.js';
import type { EventSink } from '../../observability/src/events.js';
import { newTraceId } from '../../observability/src/events.js';

export type IntakeOutcome =
  | { accepted: true; duplicate: boolean; taskId: string | null; traceId: string }
  | { accepted: false; error: 'db_unavailable' | 'misconfigured'; traceId: string };

export interface IntakeDeps {
  store: TaskStorePort;
  queue: QueueProducer;
  sink: EventSink;
  botId: string;
  now?: () => number;
  consentRequired?: boolean;
  acceptTenant?: (tenantId: string) => Promise<boolean>;
}

function safeJsonLength(raw: unknown): number {
  try {
    return JSON.stringify(raw)?.length ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Durable intake pipeline (Phase 1).
 * - Validates + normalizes the update (no secrets/message bodies in events).
 * - Ignores bot-authored / unsupported / unmapped / paused safely (no task).
 * - Persists update under UNIQUE(bot_id, update_id); duplicates ack without new tasks.
 * - Creates task with deterministic idempotency key; publishes to queue.
 * - Queue failure leaves task `received` for the sweeper (outbox recovery) but the
 *   event is still durably accepted since the DB write succeeded.
 */
export async function intakeUpdate(raw: unknown, deps: IntakeDeps): Promise<IntakeOutcome> {
  const now = deps.now ?? Date.now;
  const traceId = newTraceId();
  const t = now();

  const parsed = TelegramUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    deps.sink.emit({ traceId, event: 'webhook_rejected', reason: 'invalid_update', at: t });
    // Invalid payload: acknowledged as rejected at the HTTP layer (400). No task.
    return { accepted: true, duplicate: false, taskId: null, traceId };
  }
  const update = parsed.data;
  void safeJsonLength(raw);

  const norm = normalizeUpdate(update);

  if (norm.senderIsBot) {
    deps.sink.emit({
      traceId,
      event: 'update_ignored',
      botId: deps.botId,
      updateId: norm.updateId,
      reason: 'bot_authored',
      at: t,
    });
    return { accepted: true, duplicate: false, taskId: null, traceId };
  }

  if (!norm.hasSupportedMessage || !norm.chatId) {
    deps.sink.emit({
      traceId,
      event: 'update_ignored',
      botId: deps.botId,
      updateId: norm.updateId,
      reason: 'unsupported_type',
      at: t,
    });
    return { accepted: true, duplicate: false, taskId: null, traceId };
  }

  // Public chats are not an AI training dataset. A member chooses the dedicated
  // command after reading the published privacy notice. No other raw message is persisted.
  if (deps.consentRequired) {
    const match = norm.text?.match(/^\/ask\s+I consent:\s+([\s\S]{1,3500})$/i);
    if (
      !match ||
      !match[1].trim() ||
      !norm.senderId ||
      /\b(?:private key|seed phrase|recovery phrase|password|one.time code|otp)\b/i.test(match[1])
    ) {
      deps.sink.emit({ traceId, event: 'update_ignored', reason: 'no_consent_or_sensitive', at: t });
      return { accepted: true, duplicate: false, taskId: null, traceId };
    }
    norm.text = match[1].trim();
  }
  const conn = await deps.store.resolveTenant(deps.botId, norm.chatId);
  if (!conn) {
    deps.sink.emit({
      traceId,
      event: 'update_ignored',
      botId: deps.botId,
      updateId: norm.updateId,
      reason: 'unmapped_connection',
      at: t,
    });
    return { accepted: true, duplicate: false, taskId: null, traceId };
  }
  if (conn.status !== 'active' || (deps.acceptTenant && !(await deps.acceptTenant(conn.tenantId)))) {
    deps.sink.emit({
      traceId,
      event: 'update_ignored',
      tenantId: conn.tenantId,
      botId: deps.botId,
      updateId: norm.updateId,
      reason: conn.status === 'paused' ? 'paused_connection' : 'disconnected',
      at: t,
    });
    return { accepted: true, duplicate: false, taskId: null, traceId };
  }

  let payloadHash: string;
  try {
    payloadHash = deps.consentRequired
      ? Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              'SHA-256',
              new TextEncoder().encode(JSON.stringify({ updateId: norm.updateId, chatId: norm.chatId }))
            )
          )
        )
          .map((n) => n.toString(16).padStart(2, '0'))
          .join('')
      : hashPayload(JSON.stringify(raw));
  } catch {
    payloadHash = 'unhashable';
  }

  try {
    const { row, duplicate } = await deps.store.insertUpdate({
      tenantId: conn.tenantId,
      botId: deps.botId,
      updateId: norm.updateId,
      chatId: norm.chatId,
      payloadHash,
      now: t,
    });
    if (duplicate) {
      deps.sink.emit({
        traceId,
        event: 'update_duplicate',
        tenantId: conn.tenantId,
        botId: deps.botId,
        updateId: norm.updateId,
        at: t,
      });
      return { accepted: true, duplicate: true, taskId: null, traceId };
    }
    deps.sink.emit({
      traceId,
      event: 'update_persisted',
      tenantId: conn.tenantId,
      botId: deps.botId,
      updateId: norm.updateId,
      at: t,
    });

    const idempotencyKey = `tg:${deps.botId}:${norm.updateId}`;
    const { task } = await deps.store.createTask({
      tenantId: conn.tenantId,
      updateRowId: row.id,
      taskType: 'incoming_message',
      idempotencyKey,
      now: t,
    });
    deps.sink.emit({
      traceId,
      event: 'task_created',
      taskId: task.id,
      tenantId: conn.tenantId,
      botId: deps.botId,
      updateId: norm.updateId,
      at: t,
    });

    try {
      await deps.queue.publish({
        taskId: task.id,
        tenantId: conn.tenantId,
        traceId,
        enqueuedAt: t,
        text: norm.text ?? undefined,
        chatId: norm.chatId ?? undefined,
        updateId: norm.updateId,
      });
      await deps.store.transitionTask(task.id, 'queued', t);
      deps.sink.emit({ traceId, event: 'task_enqueued', taskId: task.id, tenantId: conn.tenantId, at: t });
    } catch {
      // Outbox recovery: task stays `received`; sweeper will publish later.
      deps.sink.emit({
        traceId,
        event: 'enqueue_deferred',
        taskId: task.id,
        tenantId: conn.tenantId,
        reason: 'queue_unavailable',
        at: t,
      });
    }
    return { accepted: true, duplicate: false, taskId: task.id, traceId };
  } catch {
    return { accepted: false, error: 'db_unavailable', traceId };
  }
}

/** Sweeper helper: publish deferred `received` tasks then run lease/retry sweep. */
export async function sweepReceived(
  store: TaskStorePort,
  queue: QueueProducer,
  sink: EventSink,
  now: number
): Promise<{ published: number; requeued: number; deadLettered: number; leaseReleased: number }> {
  let published = 0;
  for (const task of await store.listByState('received')) {
    try {
      await queue.publish({
        taskId: task.id,
        tenantId: task.tenantId,
        traceId: newTraceId(),
        enqueuedAt: now,
      });
      await store.transitionTask(task.id, 'queued', now);
      published += 1;
    } catch {
      // Still unavailable; leave for next sweep.
    }
  }
  const swept = await store.sweep(now);
  sink.emit({ traceId: newTraceId(), event: 'sweep_run', reason: `published:${published}`, at: now });
  return { published, ...swept };
}
