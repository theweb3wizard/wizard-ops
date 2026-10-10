import { DraftResultSchema } from '../../validation/src/schemas.js';

export type MockIntent = 'support' | 'moderation_signal' | 'announcement' | 'general' | 'unknown';

export interface MockClassification {
  intent: MockIntent;
  urgency: 'low' | 'normal' | 'high';
  shouldEscalate: boolean;
  rationaleCode: string;
  modelVersion: string;
}

const MOCK_VERSION = 'mock-1.0.0';

/**
 * Deterministic keyword classifier. Pure function: same input always
 * yields same output. No network, no randomness, no Date, no Math.random.
 * Used for local dev/tests only. Never authorizes actions.
 */
export function mockClassify(messageText: string): MockClassification {
  const text = (messageText ?? '').toLowerCase().slice(0, 4000);

  if (!text.trim()) {
    return {
      intent: 'unknown',
      urgency: 'low',
      shouldEscalate: false,
      rationaleCode: 'empty',
      modelVersion: MOCK_VERSION,
    };
  }
  if (/(ban|kick|mute|delete|scam|hack|stolen|drain)/.test(text)) {
    return {
      intent: 'moderation_signal',
      urgency: 'high',
      shouldEscalate: true,
      rationaleCode: 'keyword_moderation',
      modelVersion: MOCK_VERSION,
    };
  }
  if (/(price|pump|guarantee|profit|airdrop.*guarantee|seed phrase|private key|password|otp)/.test(text)) {
    return {
      intent: 'general',
      urgency: 'high',
      shouldEscalate: true,
      rationaleCode: 'keyword_sensitive',
      modelVersion: MOCK_VERSION,
    };
  }
  if (/(price\?|how (do|to)|what is|faq|help|support|when|where|docs|guide)/.test(text)) {
    return {
      intent: 'support',
      urgency: 'normal',
      shouldEscalate: false,
      rationaleCode: 'keyword_support',
      modelVersion: MOCK_VERSION,
    };
  }
  if (/(announce|launch|release|partnership)/.test(text)) {
    return {
      intent: 'announcement',
      urgency: 'normal',
      shouldEscalate: true,
      rationaleCode: 'keyword_announce',
      modelVersion: MOCK_VERSION,
    };
  }
  if (/(hi|hello|hey|gm|welcome)/.test(text)) {
    return {
      intent: 'general',
      urgency: 'low',
      shouldEscalate: false,
      rationaleCode: 'keyword_greeting',
      modelVersion: MOCK_VERSION,
    };
  }
  return {
    intent: 'unknown',
    urgency: 'low',
    shouldEscalate: true,
    rationaleCode: 'no_match',
    modelVersion: MOCK_VERSION,
  };
}

export interface MockDraftInput {
  userMessage: string;
  approvedKnowledge: Array<{ title: string; content: string; sourceId: string }>;
  responseStyle?: string;
}

/**
 * Deterministic draft builder. Returns a DraftResult-shaped object.
 * - If no approved knowledge is supplied, returns a safe abstention
 *   with high uncertainty and needsHumanReview=true (never invents facts).
 * - Otherwise cites only supplied sourceIds (first entry).
 */
export function mockDraft(input: MockDraftInput) {
  const knowledge = input.approvedKnowledge ?? [];
  if (knowledge.length === 0) {
    const result = {
      responseText:
        "I don't have an approved answer for that yet. I've flagged this for a manager to review.",
      citedKnowledgeIds: [] as string[],
      uncertainty: 'high' as const,
      needsHumanReview: true as const,
    };
    DraftResultSchema.parse(result);
    return result;
  }
  const first = knowledge[0];
  const style = (input.responseStyle ?? 'clear and helpful').slice(0, 200);
  const snippet = first.content.slice(0, 500);
  const result = {
    responseText: `Based on our approved note "${first.title}": ${snippet} (style: ${style})`,
    citedKnowledgeIds: [first.sourceId],
    uncertainty: 'low' as const,
    needsHumanReview: true as const,
  };
  DraftResultSchema.parse(result);
  return result;
}
