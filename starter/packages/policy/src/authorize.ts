import type { ActionType, PolicyDecision, RiskLevel } from '../../domain/src/types.js';

const HIGH_RISK_ACTIONS = new Set<ActionType>([
  'publish_playbook_change',
  'delete_message',
  'mute_member',
  'kick_member',
  'ban_member',
  'change_group_settings',
  'publish_announcement',
]);

const LOW_RISK_ACTIONS = new Set<ActionType>([
  'reply_approved_faq',
  'welcome_member',
  'summarize',
  'propose_playbook_change',
]);

/**
 * Example deny-by-default policy function.
 * Production implementation must load tenant settings and permissions from durable storage,
 * verify the actor/tenant/action scope, enforce quotas, and record an audit event.
 * This function is deliberately conservative and is not a complete authorization system.
 */
export function authorizeAction(action: ActionType, autoReplyEnabled: boolean): PolicyDecision {
  if (HIGH_RISK_ACTIONS.has(action)) {
    return {
      allowed: false,
      requiresApproval: true,
      risk: 'high' satisfies RiskLevel,
      reason: 'High-impact actions require an authorized human approval.',
    };
  }

  if (action === 'reply_approved_faq' && !autoReplyEnabled) {
    return {
      allowed: false,
      requiresApproval: true,
      risk: 'low',
      reason: 'Automatic FAQ replies are disabled for this community.',
    };
  }

  if (LOW_RISK_ACTIONS.has(action)) {
    return {
      allowed: true,
      requiresApproval: action === 'propose_playbook_change',
      risk: 'low',
      reason: 'Allowed by the starter policy; production checks still required.',
    };
  }

  return {
    allowed: false,
    requiresApproval: true,
    risk: 'critical',
    reason: 'Unknown action; deny by default.',
  };
}
