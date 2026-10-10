/** Queue contracts. Prod uses Cloudflare Queues; local/tests use InMemoryQueue. */

export interface QueueMessage {
  taskId: string;
  tenantId: string;
  traceId: string;
  enqueuedAt: number;
  /** Minimal processing context (queue retention is 24h; never secrets). */
  text?: string;
  chatId?: string;
  updateId?: number;
}

export interface QueueProducer {
  publish(msg: QueueMessage): Promise<void>;
}

export interface QueueConsumer {
  drain(): QueueMessage[];
}

export class InMemoryQueue implements QueueProducer, QueueConsumer {
  private items: QueueMessage[] = [];
  failures = 0;

  async publish(msg: QueueMessage): Promise<void> {
    this.items.push(msg);
  }

  drain(): QueueMessage[] {
    const out = this.items;
    this.items = [];
    return out;
  }

  get depth(): number {
    return this.items.length;
  }
}

/** Test double that fails the next N publishes to exercise outbox recovery. */
export class FlakyQueue extends InMemoryQueue {
  private failNext: number;
  constructor(failNext: number) {
    super();
    this.failNext = failNext;
  }

  override async publish(msg: QueueMessage): Promise<void> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      this.failures += 1;
      throw new Error('queue_unavailable');
    }
    await super.publish(msg);
  }
}
