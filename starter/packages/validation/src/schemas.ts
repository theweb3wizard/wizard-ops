import { z } from 'zod';

export const TelegramUpdateSchema = z
  .object({
    update_id: z.number().int().nonnegative(),
    message: z
      .object({
        message_id: z.number().int().nonnegative(),
        chat: z.object({ id: z.union([z.number(), z.string()]) }),
        from: z.object({ id: z.union([z.number(), z.string()]), is_bot: z.boolean().optional() }).optional(),
        text: z.string().max(10000).optional(),
        caption: z.string().max(10000).optional(),
      })
      .optional(),
  })
  .passthrough();

export type TelegramUpdate = z.infer<typeof TelegramUpdateSchema>;

/** Normalized, bounded view of an update. IDs are strings; text is capped. */
export interface NormalizedUpdate {
  updateId: number;
  chatId: string | null;
  messageId: string | null;
  senderId: string | null;
  senderIsBot: boolean;
  text: string | null;
  hasSupportedMessage: boolean;
}

export function normalizeUpdate(update: TelegramUpdate): NormalizedUpdate {
  const msg = update.message;
  if (!msg) {
    return {
      updateId: update.update_id,
      chatId: null,
      messageId: null,
      senderId: null,
      senderIsBot: false,
      text: null,
      hasSupportedMessage: false,
    };
  }
  const text = (msg.text ?? msg.caption ?? null)?.slice(0, 4000) ?? null;
  return {
    updateId: update.update_id,
    chatId: String(msg.chat.id),
    messageId: String(msg.message_id),
    senderId: msg.from ? String(msg.from.id) : null,
    senderIsBot: msg.from?.is_bot === true,
    text,
    hasSupportedMessage: true,
  };
}

export const DraftResultSchema = z
  .object({
    responseText: z.string().max(3000),
    citedKnowledgeIds: z.array(z.string()).max(20),
    uncertainty: z.enum(['low', 'medium', 'high']),
    needsHumanReview: z.boolean(),
  })
  .strict();

export type DraftResult = z.infer<typeof DraftResultSchema>;
