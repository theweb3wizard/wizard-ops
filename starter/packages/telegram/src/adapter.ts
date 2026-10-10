import { z } from 'zod';

export const SendMessageSchema = z
  .object({
    chatId: z.string().min(1).max(64),
    text: z.string().min(1).max(3000),
    replyToMessageId: z.string().max(32).optional(),
  })
  .strict();

export type SendMessageRequest = z.infer<typeof SendMessageSchema>;

export type SendErrorKind = 'transient' | 'permanent';

export class SendError extends Error {
  constructor(
    message: string,
    readonly kind: SendErrorKind,
    readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'SendError';
  }
}

export interface SendReceipt {
  platformMessageId: string;
  chatId: string;
}

export interface TelegramPort {
  sendMessage(req: SendMessageRequest): Promise<SendReceipt>;
}

/** Deterministic mock transport. Programmable failure script for retry tests. */
export class MockTelegramAdapter implements TelegramPort {
  sent: SendMessageRequest[] = [];
  private script: Array<'ok' | { kind: 'transient'; retryAfterMs?: number } | { kind: 'permanent' }> = [];
  readonly name = 'mock-telegram';

  enqueue(result: 'ok' | { kind: 'transient'; retryAfterMs?: number } | { kind: 'permanent' }): void {
    this.script.push(result);
  }

  async sendMessage(req: SendMessageRequest): Promise<SendReceipt> {
    const parsed = SendMessageSchema.safeParse(req);
    if (!parsed.success) throw new SendError('invalid_send_args', 'permanent');
    const next = this.script.shift() ?? 'ok';
    if (next !== 'ok') {
      if (next.kind === 'transient')
        throw new SendError('transient_send_failure', 'transient', next.retryAfterMs);
      throw new SendError('permanent_send_failure', 'permanent');
    }
    this.sent.push(parsed.data);
    return { platformMessageId: `mock-${this.sent.length}`, chatId: parsed.data.chatId };
  }
}

interface TelegramApiEnvelope {
  ok: boolean;
  result?: { message_id: number };
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number };
}

function classifyStatus(status: number): SendErrorKind {
  if (status === 429 || status >= 500) return 'transient';
  return 'permanent';
}

/**
 * Live Bot API adapter. Server-side only: token is held in memory, never logged,
 * never returned to clients, never placed in prompts. Fail closed without token.
 */
export class LiveTelegramAdapter implements TelegramPort {
  private token: string;
  constructor(
    token: string | undefined,
    private timeoutMs = 8000
  ) {
    if (!token) throw new Error('telegram_misconfigured:missing_bot_token');
    this.token = token;
  }

  async sendMessage(req: SendMessageRequest): Promise<SendReceipt> {
    const parsed = SendMessageSchema.safeParse(req);
    if (!parsed.success) throw new SendError('invalid_send_args', 'permanent');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: parsed.data.chatId,
          text: parsed.data.text,
          reply_to_message_id: parsed.data.replyToMessageId,
        }),
        signal: ctrl.signal,
      });
      let envelope: TelegramApiEnvelope;
      try {
        envelope = (await res.json()) as TelegramApiEnvelope;
      } catch {
        throw new SendError(`bad_gateway:${res.status}`, classifyStatus(res.status));
      }
      if (!res.ok || !envelope.ok) {
        const code = envelope.error_code ?? res.status;
        const kind = classifyStatus(code);
        const retryAfterMs =
          envelope.parameters?.retry_after !== undefined ? envelope.parameters.retry_after * 1000 : undefined;
        throw new SendError(`telegram_rejected:${code}`, kind, retryAfterMs);
      }
      return {
        platformMessageId: String(envelope.result?.message_id ?? 'unknown'),
        chatId: parsed.data.chatId,
      };
    } catch (e) {
      if (e instanceof SendError) throw e;
      if (e instanceof Error && e.name === 'AbortError') throw new SendError('send_timeout', 'transient');
      throw new SendError('send_transport_error', 'transient');
    } finally {
      clearTimeout(timer);
    }
  }
}
