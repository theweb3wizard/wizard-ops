import { DraftResultSchema } from '../../validation/src/schemas.js';
import { BudgetError, BudgetLedger } from '../../policy/src/budget.js';
import type { UsagePort } from '../../db/src/ports.js';
import {
  classifyWithFallback,
  estimateCostUsd,
  estimateTokens,
  type ClassificationProvider,
  type ClassificationResult,
  type DraftInput,
  type DraftProvider,
  type DraftResult,
} from './providers.js';

export interface PipelineCaps {
  maxCalls: number;
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface PipelineResult {
  classification: ClassificationResult;
  draft: DraftResult | null;
  escalate: boolean;
  reason: string;
  callsMade: number;
}

/** Tiny concurrency guard for the worker (single isolate). */
export class ConcurrencyGate {
  private active = 0;
  constructor(private max = 4) {}
  tryEnter(): boolean {
    if (this.active >= this.max) return false;
    this.active += 1;
    return true;
  }
  leave(): void {
    this.active = Math.max(0, this.active - 1);
  }
}

/**
 * Bounded model pipeline: classify (primary+fallback count as calls) then draft.
 * - Reserves budget before each call; reconciles actuals after.
 * - Caps calls, output tokens, and knowledge/context sizes.
 * - Invalid/failed/over-budget calls degrade to escalate with draft=null.
 * - Output is a proposal only; callers must pass it through the policy gate.
 */
export async function runModelPipeline(args: {
  tenantId: string;
  taskId: string;
  messageText: string;
  ruleSummaries: string[];
  knowledge: DraftInput['approvedKnowledge'];
  recentContext: string[];
  responseStyle: string;
  classifier: ClassificationProvider;
  classifierFallback: ClassificationProvider;
  drafter: DraftProvider;
  budgets: BudgetLedger;
  usage: UsagePort;
  caps: PipelineCaps;
  now?: number;
}): Promise<PipelineResult> {
  const now = args.now ?? Date.now();
  let callsMade = 0;
  const fail = (reason: string, classification?: ClassificationResult): PipelineResult => ({
    classification: classification ?? {
      intent: 'unknown',
      urgency: 'normal',
      shouldEscalate: true,
      rationaleCode: 'pipeline_unavailable',
      modelVersion: 'pipeline-none',
    },
    draft: null,
    escalate: true,
    reason,
    callsMade,
  });

  const inputTokens =
    estimateTokens(args.messageText) + args.ruleSummaries.reduce((s, r) => s + estimateTokens(r), 0);
  try {
    args.budgets.reserve(args.tenantId, estimateCostUsd('decisions-api', inputTokens, 0), now);
  } catch (e) {
    if (e instanceof BudgetError) return fail('budget_exhausted:classify');
    throw e;
  }

  const started = Date.now();
  let classified;
  try {
    classified = await classifyWithFallback(
      {
        tenantId: args.tenantId,
        taskId: args.taskId,
        messageText: args.messageText.slice(0, 4000),
        ruleSummaries: args.ruleSummaries.slice(0, 10),
      },
      args.classifier,
      args.classifierFallback
    );
    callsMade += classified.fallbackUsed ? 2 : 1;
  } catch {
    return fail('classifier_failed');
  }
  if (callsMade > args.caps.maxCalls) return fail('call_cap_exceeded', classified?.result);
  const latencyMs = Date.now() - started;
  args.budgets.reconcile(args.tenantId, estimateCostUsd(classified.via, inputTokens, 0), now);
  await args.usage.record({
    tenantId: args.tenantId,
    taskId: args.taskId,
    provider: classified.via,
    model: classified.result.modelVersion,
    callType: classified.fallbackUsed ? 'fallback' : 'classification',
    inputTokens,
    outputTokens: 0,
    estimatedCostUsd: estimateCostUsd(classified.via, inputTokens, 0),
    latencyMs,
    createdAt: now,
  });

  // Draft only when there is something safe to say; otherwise escalate.
  if (args.knowledge.length === 0) {
    return {
      classification: classified.result,
      draft: null,
      escalate: true,
      reason: 'no_approved_knowledge',
      callsMade,
    };
  }
  if (callsMade + 1 > args.caps.maxCalls) {
    return {
      classification: classified.result,
      draft: null,
      escalate: true,
      reason: 'call_cap_exceeded:draft',
      callsMade,
    };
  }

  const draftInput: DraftInput = {
    approvedKnowledge: args.knowledge.slice(0, 5),
    recentRelevantContext: args.recentContext.slice(0, 3).map((c) => c.slice(0, 500)),
    userMessage: args.messageText.slice(0, 4000),
    responseStyle: args.responseStyle.slice(0, 200),
    tenantId: args.tenantId,
    taskId: args.taskId,
  };
  const draftTokens = estimateTokens(JSON.stringify(draftInput));
  try {
    args.budgets.reserve(
      args.tenantId,
      estimateCostUsd(args.drafter.modelId, draftTokens, args.caps.maxOutputTokens),
      now
    );
  } catch (e) {
    if (e instanceof BudgetError)
      return {
        classification: classified.result,
        draft: null,
        escalate: true,
        reason: 'budget_exhausted:draft',
        callsMade,
      };
    throw e;
  }

  const dStarted = Date.now();
  try {
    const raw = await args.drafter.draft(draftInput);
    callsMade += 1;
    const parsed = DraftResultSchema.safeParse(raw);
    if (!parsed.success)
      return {
        classification: classified.result,
        draft: null,
        escalate: true,
        reason: 'invalid_draft_output',
        callsMade,
      };
    const draft = parsed.data;
    if (draft.responseText.length > args.caps.maxOutputTokens * 4) {
      return {
        classification: classified.result,
        draft: null,
        escalate: true,
        reason: 'output_cap_exceeded',
        callsMade,
      };
    }
    // Same-tenant grounding check happens in Phase 5 retrieval; here enforce that
    // cited IDs are a subset of supplied knowledge IDs.
    const supplied = new Set(args.knowledge.map((k) => k.sourceId));
    if (!draft.citedKnowledgeIds.every((id) => supplied.has(id))) {
      return {
        classification: classified.result,
        draft: null,
        escalate: true,
        reason: 'ungrounded_citation',
        callsMade,
      };
    }
    const dLatency = Date.now() - dStarted;
    const outTokens = estimateTokens(draft.responseText);
    const draftModel = args.drafter.modelId;
    args.budgets.reconcile(args.tenantId, estimateCostUsd(draftModel, draftTokens, outTokens), now);
    await args.usage.record({
      tenantId: args.tenantId,
      taskId: args.taskId,
      provider: args.drafter.name,
      model: draftModel,
      callType: 'draft',
      inputTokens: draftTokens,
      outputTokens: outTokens,
      estimatedCostUsd: estimateCostUsd(draftModel, draftTokens, outTokens),
      latencyMs: dLatency,
      createdAt: now,
    });
    return {
      classification: classified.result,
      draft,
      escalate: draft.needsHumanReview,
      reason: 'proposal',
      callsMade,
    };
  } catch {
    return {
      classification: classified.result,
      draft: null,
      escalate: true,
      reason: 'draft_failed',
      callsMade,
    };
  }
}
