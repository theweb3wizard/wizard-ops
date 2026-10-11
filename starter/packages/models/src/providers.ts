import { z } from 'zod';
import { DraftResultSchema } from '../../validation/src/schemas.js';
import { mockClassify, mockDraft } from './mockProvider.js';

/** Pinned model IDs. Re-verify against the source register before live use. */
export const DRAFT_MODEL_DEFAULT = 'gpt-6-luna';
export const DECISIONS_MODEL = 'gpt-6-luna';

export const ClassificationSchema = z
  .object({
    intent: z.enum(['support', 'moderation_signal', 'announcement', 'general', 'unknown']),
    urgency: z.enum(['low', 'normal', 'high']),
    shouldEscalate: z.boolean(),
    rationaleCode: z.string().max(64),
    modelVersion: z.string().max(64),
  })
  .strict();

export type ClassificationResult = z.infer<typeof ClassificationSchema>;
export type DraftResult = z.infer<typeof DraftResultSchema>;

export interface ClassifyInput {
  tenantId: string;
  messageText: string;
  ruleSummaries: string[];
  taskId?: string;
}

export interface DraftInput {
  approvedKnowledge: Array<{ title: string; content: string; sourceId: string }>;
  recentRelevantContext: string[];
  userMessage: string;
  responseStyle: string;
  tenantId?: string;
  taskId?: string;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly kind: 'timeout' | 'rate_limited' | 'invalid_output' | 'over_budget' | 'unavailable',
    readonly retryable: boolean
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface ClassificationProvider {
  readonly name: string;
  classify(input: ClassifyInput): Promise<ClassificationResult>;
}

export interface DraftProvider {
  readonly name: string;
  readonly modelId: string;
  draft(input: DraftInput): Promise<DraftResult>;
}

/** Deterministic local providers. No network. */
export class MockClassificationProvider implements ClassificationProvider {
  readonly name = 'mock-classifier';
  calls = 0;
  async classify(input: ClassifyInput): Promise<ClassificationResult> {
    this.calls += 1;
    const r = mockClassify(input.messageText.slice(0, 4000));
    return ClassificationSchema.parse({ ...r, modelVersion: 'mock-1.0.0' });
  }
}

export class MockDraftProvider implements DraftProvider {
  readonly name = 'mock-draft';
  readonly modelId = 'mock-1.0.0';
  calls = 0;
  async draft(input: DraftInput): Promise<DraftResult> {
    this.calls += 1;
    return mockDraft({
      userMessage: input.userMessage.slice(0, 4000),
      approvedKnowledge: input.approvedKnowledge.slice(0, 5).map((k) => ({
        title: k.title.slice(0, 200),
        content: k.content.slice(0, 2000),
        sourceId: k.sourceId,
      })),
      responseStyle: input.responseStyle,
    });
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ProviderError(`${label}_timeout`, 'timeout', true)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Live Decisions API stub behind the interface. Fail closed without a key;
 * validates typed output; maps HTTP failures to ProviderError. Real endpoint
 * wiring is verified in staging (Phase 8) against the source register.
 */
export class DecisionsApiProvider implements ClassificationProvider {
  readonly name = 'decisions-api';
  constructor(
    private apiKey: string | undefined,
    private timeoutMs = 6000
  ) {
    if (!apiKey) throw new ProviderError('decisions_unavailable:no_key', 'unavailable', false);
  }
  async classify(input: ClassifyInput): Promise<ClassificationResult> {
    void input;
    return withTimeout(
      Promise.reject(new ProviderError('decisions_unavailable:stub', 'unavailable', false)),
      this.timeoutMs,
      'decisions'
    );
  }
}

/** Live Responses structured-output stub (classification fallback + drafting). */
export class ResponsesProvider implements ClassificationProvider, DraftProvider {
  readonly name = 'responses-api';
  readonly modelId: string;
  constructor(
    private apiKey: string | undefined,
    private model = DRAFT_MODEL_DEFAULT,
    private timeoutMs = 10000
  ) {
    if (!apiKey) throw new ProviderError('responses_unavailable:no_key', 'unavailable', false);
    this.modelId = model;
  }
  async classify(_input: ClassifyInput): Promise<ClassificationResult> {
    void _input;
    return withTimeout(
      Promise.reject(new ProviderError('responses_unavailable:stub', 'unavailable', false)),
      this.timeoutMs,
      'responses-classify'
    );
  }
  async draft(_input: DraftInput): Promise<DraftResult> {
    void _input;
    return withTimeout(
      Promise.reject(new ProviderError('responses_unavailable:stub', 'unavailable', false)),
      this.timeoutMs,
      'responses-draft'
    );
  }
}

/** Composite: Decisions -> Responses structured -> safe escalate. Never throws outward. */
export async function classifyWithFallback(
  input: ClassifyInput,
  primary: ClassificationProvider,
  fallback: ClassificationProvider
): Promise<{ result: ClassificationResult; via: string; fallbackUsed: boolean }> {
  try {
    const r = await primary.classify(input);
    return { result: r, via: primary.name, fallbackUsed: false };
  } catch {
    try {
      const r = await fallback.classify(input);
      return { result: r, via: fallback.name, fallbackUsed: true };
    } catch {
      return {
        result: {
          intent: 'unknown',
          urgency: 'normal',
          shouldEscalate: true,
          rationaleCode: 'classifier_unavailable',
          modelVersion: 'fallback-none',
        },
        via: 'none',
        fallbackUsed: true,
      };
    }
  }
}

/** Published-rate cost model (standard short-context). Free legs cost $0. Re-check before launch. */
export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  if (model === 'decisions-api') return (inputTokens / 1_000_000) * 0.1;
  if (/^(mock|router|cache)/.test(model)) return 0;
  void model;
  return (inputTokens / 1_000_000) * 0.1 + (outputTokens / 1_000_000) * 0.5;
}

/** Rough reservation estimator (~4 chars/token). Reconciled against actuals after calls. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
