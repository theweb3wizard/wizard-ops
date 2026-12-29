/**
 * Typed API client. Dev tokens are user-supplied credentials held in session
 * memory only — never logged, never persisted to storage.
 */
import type {
  ApprovalsResp,
  AssuranceResponse,
  AssuranceResult,
  OfficialFact,
  ApproveEcho,
  AuditResp,
  KnowledgeResp,
  StatusResp,
  TasksResp,
  UsageResp,
} from './types';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

async function call<T>(base: string, token: string, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError('network_unreachable', 0);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(body.error ?? `http_${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

export interface ApiClient {
  status(): Promise<StatusResp>;
  tasks(state?: string): Promise<TasksResp>;
  approvals(): Promise<ApprovalsResp>;
  approveEcho(id: string): Promise<ApproveEcho>;
  approveConfirm(id: string): Promise<ApproveEcho>;
  reject(id: string): Promise<{ ok: boolean }>;
  knowledge(): Promise<KnowledgeResp>;
  assurance(): Promise<AssuranceResponse>;
  previewOfficial(question: string): Promise<{ ok: boolean; result: AssuranceResult }>;
  archiveKnowledge(id: string): Promise<{ ok: boolean }>;
  createKnowledge(input: {
    title: string;
    content: string;
    category: string;
    officialFact?: OfficialFact;
  }): Promise<{
    ok: boolean;
    entry: import('./types').KnowledgeEntry;
  }>;
  approveKnowledge(id: string): Promise<{ ok: boolean }>;
  pause(): Promise<{ ok: boolean; paused: boolean }>;
  resume(): Promise<{ ok: boolean; paused: boolean }>;
  usage(): Promise<UsageResp>;
  audit(): Promise<AuditResp>;
}

export function createClient(base: string, token: string): ApiClient {
  const post = <T>(path: string, body: unknown) =>
    call<T>(base, token, path, { method: 'POST', body: JSON.stringify(body) });
  return {
    status: () => call<StatusResp>(base, token, '/api/status'),
    tasks: (state?: string) =>
      call<TasksResp>(base, token, state ? `/api/tasks?state=${encodeURIComponent(state)}` : '/api/tasks'),
    approvals: () => call<ApprovalsResp>(base, token, '/api/approvals'),
    approveEcho: (id: string) => post<ApproveEcho>(`/api/approvals/${encodeURIComponent(id)}/approve`, {}),
    approveConfirm: (id: string) =>
      post<ApproveEcho>(`/api/approvals/${encodeURIComponent(id)}/approve`, { confirm: true }),
    reject: (id: string) => post<{ ok: boolean }>(`/api/approvals/${encodeURIComponent(id)}/reject`, {}),
    knowledge: () => call<KnowledgeResp>(base, token, '/api/knowledge'),
    assurance: () => call<AssuranceResponse>(base, token, '/api/assurance'),
    previewOfficial: (question) => post('/api/assurance/preview', { question }),
    archiveKnowledge: (id) => post('/api/knowledge/' + encodeURIComponent(id) + '/archive', {}),
    createKnowledge: (input) => post('/api/knowledge', input),
    approveKnowledge: (id: string) => post(`/api/knowledge/${encodeURIComponent(id)}/approve`, {}),
    pause: () => post('/api/pause', {}),
    resume: () => post('/api/resume', {}),
    usage: () => call<UsageResp>(base, token, '/api/usage'),
    audit: () => call<AuditResp>(base, token, '/api/audit'),
  };
}

export interface ErrorGuidance {
  title: string;
  happened: string;
  next: string;
}

/** Every error answers: what happened, what was (not) done, what to do next. */
export function explainError(err: unknown): ErrorGuidance {
  const code = err instanceof ApiError ? err.code : 'unknown';
  switch (code) {
    case 'network_unreachable':
      return {
        title: 'Could not reach the server',
        happened: 'The request never left this browser. Nothing was changed.',
        next: 'Check the API base URL, make sure the worker is running, then retry.',
      };
    case 'unauthorized':
      return {
        title: 'Session not accepted',
        happened: 'The server rejected the token. Nothing was changed.',
        next: 'Re-enter a valid development token shaped dev-<workspace>-<role>-<name>.',
      };
    case 'forbidden':
      return {
        title: 'Permission denied',
        happened: 'Your role is not allowed to do this. The server blocked it; nothing was changed.',
        next: 'Ask a workspace owner or admin for access, or switch to an authorized session.',
      };
    case 'forbidden_role_mismatch':
      return {
        title: 'Role does not match workspace membership',
        happened: 'This token claims a role the workspace does not grant you. Nothing was changed.',
        next: 'Use the role assigned to you in this workspace, or ask an owner to update it.',
      };
    case 'approval_expired':
      return {
        title: 'Approval expired',
        happened: 'The approval window closed before a decision was recorded. No action ran.',
        next: 'Review the current context and, if still appropriate, handle it as a fresh task.',
      };
    case 'approval_forbidden_role':
      return {
        title: 'Your role cannot approve this action',
        happened: 'The server refused the decision. No action ran.',
        next: 'Hand it to a role permitted for this action type (see the permission table in Team).',
      };
    case 'not_found':
    case 'approval_not_found':
    case 'entry_not_found':
      return {
        title: 'Item no longer available',
        happened: 'It may have been decided, removed, or belong to another workspace. Nothing was changed.',
        next: 'Reload the list and continue from the current state.',
      };
    case 'misconfigured':
      return {
        title: 'Server misconfigured',
        happened: 'The server refused to operate rather than run unsafely. Nothing was changed.',
        next: 'Ask the operator to check server environment configuration, then retry.',
      };
    case 'invalid_source':
      return {
        title: 'Use a verified official HTTPS source',
        happened: 'The source URL was rejected. No revision was saved.',
        next: 'Enter a full HTTPS web link with no login details, custom port, or local address.',
      };
    case 'invalid_effective_window':
      return {
        title: 'Invalid validity window',
        happened: 'The dates do not define an eligible release window.',
        next: 'Choose an expiry after the start time, at most 366 days apart.',
      };
    case 'invalid_topic':
    case 'invalid_revision':
    case 'invalid_aliases':
    case 'duplicate_aliases':
    case 'duplicate_official_revision':
      return {
        title: 'Revise the topic, revision or matching phrases',
        happened: 'The registry did not accept the metadata.',
        next: 'Use a lowercase hyphenated topic, a unique positive revision and 1–12 different phrases.',
      };
    case 'links_belong_in_source':
    case 'sensitive_answer':
    case 'invalid_official_answer':
      return {
        title: 'Review the exact answer',
        happened: 'Unsafe or invalid answer text was held.',
        next: 'Use plain approved text, the dedicated official source field, and never request credentials.',
      };
    case 'official_fact_expired':
    case 'official_answer_stale_or_conflicting':
      return {
        title: 'This official revision is not current',
        happened: 'The previous approval cannot authorize a fresh answer.',
        next: 'Review active revisions, archive overlap and create a new proposal under current guidance.',
      };
    case 'invalid_entry:empty':
      return {
        title: 'Knowledge entry incomplete',
        happened: 'Title and content are both required. Nothing was saved.',
        next: 'Fill in both fields and save again — your input is preserved.',
      };
    case 'invalid_entry:too_long':
      return {
        title: 'Knowledge entry too long',
        happened: 'Content exceeds 8,000 characters. Nothing was saved.',
        next: 'Shorten the content and save again — your input is preserved.',
      };
    case 'entry_archived':
      return {
        title: 'Entry is archived',
        happened: 'Archived entries cannot change state. Nothing was changed.',
        next: 'Create a new entry if the information is still needed.',
      };
    default:
      if (code.startsWith('approval_not_pending:') || code.startsWith('approval_not_approved:')) {
        return {
          title: 'Already decided',
          happened: `Current state is ${code.split(':')[1] ?? 'decided'}. A stale page cannot re-run it. Nothing was changed.`,
          next: 'Reload to see the current state.',
        };
      }
      if (code.startsWith('http_')) {
        return {
          title: `Request failed (${code})`,
          happened: 'The server did not confirm the change, so assume nothing was changed.',
          next: 'Reload to check the current state, then retry if appropriate.',
        };
      }
      return {
        title: 'Something went wrong',
        happened: `The server reported: ${code}. Assume nothing was changed.`,
        next: 'Reload to check the current state, then retry or ask for help in Help.',
      };
  }
}
