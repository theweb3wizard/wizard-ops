/** Backend response shapes. Mirrors starter/apps/worker/src/api.ts (read-only copy). */

export type Role = 'owner' | 'admin' | 'operator' | 'moderator' | 'viewer';

export interface StatusResp {
  ok: boolean;
  tenantId: string;
  userId?: string;
  role: Role;
  paused: boolean;
  globalKilled: boolean;
  pendingApprovals: number;
  usageUsd: number;
}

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

export interface TaskSummary {
  id: string;
  state: TaskState;
  attempts: number;
  errorCode: string | null;
  createdAt: number;
}

export interface TasksResp {
  ok: boolean;
  tasks: TaskSummary[];
}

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

export type ApprovalStatus = 'pending' | 'approved' | 'rejected' | 'expired' | 'executed';

export interface ApprovalRecord {
  id: string;
  tenantId: string;
  taskId: string;
  action: ActionType;
  proposedArgs: Record<string, unknown>;
  proposedArgsHash: string;
  status: ApprovalStatus;
  expiresAt: number;
  approvedBy: string | null;
  approverRole: Role | null;
  policyVersion: string;
  createdAt: number;
  decidedAt: number | null;
}

export interface ApprovalsResp {
  ok: boolean;
  approvals: ApprovalRecord[];
}

export interface ApproveEcho {
  ok: boolean;
  requiresConfirmation?: boolean;
  action?: ActionType;
  proposedArgs?: Record<string, unknown>;
  expiresAt?: number;
  approval?: ApprovalRecord;
}

export type EntryStatus = 'draft' | 'approved' | 'archived';

export interface KnowledgeEntry {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  category: string;
  source: string;
  status: EntryStatus;
  version: number;
  createdBy: string | null;
  updatedAt: number;
}

export interface KnowledgeResp {
  ok: boolean;
  entries: KnowledgeEntry[];
}

export interface UsageRecord {
  id: string;
  tenantId: string;
  taskId: string;
  provider: string;
  model: string;
  callType: 'classification' | 'draft' | 'fallback';
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  createdAt: number;
}

export interface UsageResp {
  ok: boolean;
  totalUsd: number;
  calls: number;
  rows: UsageRecord[];
}

export type AuditOutcome = 'proposed' | 'authorized' | 'attempted' | 'confirmed' | 'failed' | 'blocked';

export interface AuditEntry {
  id: string;
  tenantId: string;
  actorType: 'agent' | 'manager' | 'system';
  actorId: string;
  action: string;
  policyVersion: string;
  approvalId?: string;
  outcome: AuditOutcome;
  sourceUpdateId?: number;
  createdAt: number;
}

export interface AuditResp {
  ok: boolean;
  entries: AuditEntry[];
}

export interface OfficialFact {
  topic: string;
  revision: number;
  aliases: string[];
  sourceUrl: string;
  effectiveAt: number;
  expiresAt: number;
}
export interface AnswerEvidence {
  entryId: string;
  topic: string;
  revision: number;
  version: number;
  sourceUrl: string;
  effectiveAt: number;
  expiresAt: number;
}
export type AssuranceResult =
  | { status: 'ready'; text: string; evidence: AnswerEvidence }
  | { status: 'hold'; reason: string }
  | { status: 'unmatched' };
export interface AssuranceResponse {
  ok: boolean;
  entries: Array<KnowledgeEntry & { officialFact?: OfficialFact }>;
  topics: Array<{ topic: string; status: 'ready' | 'hold'; evidence?: AnswerEvidence; reason?: string }>;
  invalid: boolean;
  current: number;
  blocked: number;
}
