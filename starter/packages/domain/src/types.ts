export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type TaskState =
  | 'received'
  | 'queued'
  | 'processing'
  | 'needs_approval'
  | 'retry_wait'
  | 'completed'
  | 'ignored'
  | 'rejected'
  | 'failed';

export type ActionType =
  | 'reply_approved_faq'
  | 'welcome_member'
  | 'summarize'
  | 'propose_playbook_change'
  | 'publish_playbook_change'
  | 'delete_message'
  | 'mute_member'
  | 'kick_member'
  | 'ban_member'
  | 'change_group_settings'
  | 'publish_announcement';

export interface PolicyDecision {
  allowed: boolean;
  requiresApproval: boolean;
  risk: RiskLevel;
  reason: string;
}

export interface IncomingCommunityMessage {
  tenantId: string;
  platform: 'telegram';
  chatId: string;
  updateId: string;
  messageId: string;
  senderId: string;
  text: string;
}
