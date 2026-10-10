import type { ActionType, PolicyDecision } from '../../domain/src/types.js';
import { ACTION_REGISTRY, CRITICAL_ACTIONS, POLICY_VERSION } from './registry.js';
import type { Role } from './roles.js';
import type { SwitchState } from './switches.js';
import type { RateLimiter } from './rateLimit.js';
import { BudgetError, type BudgetLedger } from './budget.js';

export interface GuardRequest {
  tenantId: string;
  userId: string;
  role: Role | null;
  action: string;
  autoReplyEnabled: boolean;
  estimateUsd?: number;
  rateScope?: string[];
  now?: number;
}

export interface GuardDeps {
  switches: SwitchState;
  budgets: BudgetLedger;
  limiter: RateLimiter;
}

const deny = (reason: string, risk: PolicyDecision['risk'] = 'critical'): PolicyDecision => ({
  allowed: false,
  requiresApproval: true,
  risk,
  reason,
});

/**
 * Code-enforced authorization. Order: kill switch -> pause -> critical/model
 * boundary -> registry (deny unknown) -> role -> settings -> rate limit -> budget.
 * Model proposals carry no authority; this function is the authority.
 */
export function authorizeRequest(req: GuardRequest, deps: GuardDeps): PolicyDecision {
  const now = req.now ?? Date.now();

  try {
    deps.switches.checkExecutable(req.tenantId);
  } catch {
    return {
      allowed: false,
      requiresApproval: false,
      risk: 'critical',
      reason: 'Blocked by kill switch or pause.',
    };
  }

  if (CRITICAL_ACTIONS.has(req.action)) {
    return deny('Critical account/security actions are never model-authorized; operator only.');
  }

  const spec = ACTION_REGISTRY[req.action as ActionType];
  if (!spec) return deny(`Unknown action; deny by default. (policy ${POLICY_VERSION})`);

  if (!req.role) return deny('No membership role for this tenant.', spec.risk);

  if (req.action === 'reply_approved_faq' && !req.autoReplyEnabled) {
    return {
      allowed: false,
      requiresApproval: true,
      risk: 'low',
      reason: 'Automatic FAQ replies are disabled.',
    };
  }

  if (req.rateScope) {
    const rl = deps.limiter.check(req.rateScope, now);
    if (!rl.allowed) {
      return {
        allowed: false,
        requiresApproval: false,
        risk: spec.risk,
        reason: 'Rate limit exceeded; retry later.',
      };
    }
  }

  if (req.estimateUsd !== undefined && req.estimateUsd > 0) {
    try {
      deps.budgets.reserve(req.tenantId, req.estimateUsd, now);
    } catch (e) {
      if (e instanceof BudgetError) {
        return {
          allowed: false,
          requiresApproval: false,
          risk: spec.risk,
          reason: 'AI budget exhausted; nonessential work paused.',
        };
      }
      throw e;
    }
  }

  if (spec.mode === 'auto') {
    return {
      allowed: true,
      requiresApproval: false,
      risk: spec.risk,
      reason: `Allowed by policy ${POLICY_VERSION}.`,
    };
  }
  return {
    allowed: false,
    requiresApproval: true,
    risk: spec.risk,
    reason: 'Requires scoped human approval.',
  };
}
