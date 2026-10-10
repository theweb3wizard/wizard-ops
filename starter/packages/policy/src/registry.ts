import type { ActionType, RiskLevel } from '../../domain/src/types.js';

export const POLICY_VERSION = 'phase2-1.0.0';

export type ApprovalMode = 'auto' | 'approval' | 'operator' | 'never-model';

export interface ActionSpec {
  risk: RiskLevel;
  mode: ApprovalMode;
  description: string;
}

/** Deny-by-default registry. Unknown actions are absent -> denied. */
export const ACTION_REGISTRY: Record<ActionType, ActionSpec> = {
  reply_approved_faq: { risk: 'low', mode: 'auto', description: 'Grounded FAQ reply, opt-in only' },
  welcome_member: { risk: 'low', mode: 'auto', description: 'Predictable greeting, opt-in only' },
  summarize: { risk: 'low', mode: 'auto', description: 'Tenant-scoped summary, no side effect' },
  propose_playbook_change: {
    risk: 'low',
    mode: 'approval',
    description: 'Proposal only; publish needs approval',
  },
  publish_playbook_change: { risk: 'high', mode: 'approval', description: 'Durable fact change' },
  delete_message: { risk: 'high', mode: 'approval', description: 'Punitive/irreversible' },
  mute_member: { risk: 'high', mode: 'approval', description: 'Punitive' },
  kick_member: { risk: 'high', mode: 'approval', description: 'Punitive' },
  ban_member: { risk: 'high', mode: 'approval', description: 'Punitive' },
  change_group_settings: { risk: 'high', mode: 'approval', description: 'Security-sensitive' },
  publish_announcement: { risk: 'high', mode: 'approval', description: 'Official statement' },
};

export type CriticalAction =
  'change_billing' | 'rotate_secret' | 'transfer_ownership' | 'change_security_policy';

/** Critical actions are never model-authorized and operator-only. No ActionType maps here. */
export const CRITICAL_ACTIONS: ReadonlySet<string> = new Set<string>([
  'change_billing',
  'rotate_secret',
  'transfer_ownership',
  'change_security_policy',
]);
