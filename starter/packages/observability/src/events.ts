/** Minimal structured lifecycle events. Redacted by construction: never log text, tokens, or secrets. */

export type LifecycleEventName =
  | 'webhook_received'
  | 'webhook_rejected'
  | 'update_duplicate'
  | 'update_ignored'
  | 'update_persisted'
  | 'task_created'
  | 'task_enqueued'
  | 'enqueue_deferred'
  | 'task_claimed'
  | 'task_completed'
  | 'task_ignored'
  | 'task_retry_scheduled'
  | 'task_failed'
  | 'sweep_run';

export interface LifecycleEvent {
  traceId: string;
  event: LifecycleEventName;
  taskId?: string;
  tenantId?: string;
  botId?: string;
  updateId?: number;
  reason?: string;
  attempt?: number;
  at: number;
}

export interface EventSink {
  emit(e: LifecycleEvent): void;
  readonly events: LifecycleEvent[];
}

export function createMemorySink(): EventSink {
  const events: LifecycleEvent[] = [];
  return {
    emit(e: LifecycleEvent) {
      events.push(e);
    },
    get events() {
      return events;
    },
  };
}

export function newTraceId(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `trace-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}
