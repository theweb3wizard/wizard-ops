import { useState } from 'react';
import type { ApiClient } from '../api';
import { canViewAudit, useSession } from '../session';
import {
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PermDenied,
  Planned,
  Section,
  StatusBadge,
  deriveMode,
  fmtTime,
  useFetch,
} from '../ui';

export function Settings({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const auditPermitted = canViewAudit(info?.role ?? 'viewer');
  const status = useFetch(() => client.status(), `status${key}`);
  const audit = useFetch(
    () => (auditPermitted ? client.audit() : Promise.resolve({ ok: true as const, entries: [] })),
    auditPermitted ? `audit${key}` : 'audit-skipped'
  );
  const [tab, setTab] = useState<
    'behavior' | 'escalation' | 'automation' | 'notifications' | 'data' | 'audit'
  >('behavior');

  const st = status.data;

  return (
    <div>
      <div className="page-head">
        <h1>Settings</h1>
        <p>
          Behavior, escalation, automation, notifications, team-adjacent access, retention, and the audit
          trail. Live enforced state comes from the server; editable settings without a backend endpoint are
          marked Planned.
        </p>
      </div>

      <Section title="Currently enforced">
        {status.loading && !st && <LoadingState label="Loading enforced state…" />}
        {status.error && !st && <ErrorState error={status.error} onRetry={status.reload} />}
        {st && (
          <dl className="kv">
            <dt>Mode</dt>
            <dd>
              <StatusBadge Tone={deriveMode(st).Tone} label={deriveMode(st).label} />
            </dd>
            <dt>Automation</dt>
            <dd>{st.paused ? 'Paused — new side effects blocked' : 'Running configured behavior'}</dd>
            <dt>Platform hold</dt>
            <dd>{st.globalKilled ? 'Active — side effects blocked platform-wide' : 'None'}</dd>
            <dt>Your role</dt>
            <dd>
              <code>{st.role}</code>
            </dd>
          </dl>
        )}
      </Section>

      <div className="tabs" role="tablist" aria-label="Settings sections">
        {(
          [
            ['behavior', 'Behavior'],
            ['escalation', 'Escalation'],
            ['automation', 'Automation'],
            ['notifications', 'Notifications'],
            ['data', 'Workspace and data'],
            ['audit', 'Audit trail'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="tab-btn"
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'behavior' && (
        <Section title="Response style and triggers">
          <Planned reason="Behavior settings have no backend endpoint. Style changes wording only — never truth requirements or permissions." />
          <fieldset disabled aria-label="Response style (planned)">
            <legend>Response style (disabled preview)</legend>
            {['Clear and concise', 'Friendly and welcoming', 'Professional', 'Custom guidance'].map((s) => (
              <div className="radio-row" key={s}>
                <input type="radio" name="style" disabled />
                <label>{s}</label>
              </div>
            ))}
          </fieldset>
          <fieldset disabled aria-label="When should the agent speak (planned)">
            <legend>When should the agent speak (disabled preview)</legend>
            {[
              'Only when directly mentioned',
              'Answer approved FAQ matches',
              'Welcome new members',
              'Draft responses for review',
              'Create internal summaries',
              'Escalate specific topics or uncertainty',
            ].map((s) => (
              <div className="check-row" key={s}>
                <input type="checkbox" disabled />
                <label>{s}</label>
              </div>
            ))}
          </fieldset>
        </Section>
      )}

      {tab === 'escalation' && (
        <Section title="Escalation routes and topics">
          <Planned reason="Escalation settings have no backend endpoint. Delivery is never claimed without confirmation." />
          <fieldset disabled aria-label="Escalation (planned)">
            <legend>Escalation (disabled preview)</legend>
            <Field label="Route escalations to">
              <select disabled>
                <option>Workspace owner</option>
              </select>
            </Field>
            {[
              'Financial and token-price claims',
              'Security incidents and scams',
              'Wallet and account issues',
              'Legal or emergency-like claims',
              'Conflicts involving named people',
              'Unverified project promises',
              'Conflicting knowledge',
              'Low confidence',
            ].map((t) => (
              <div className="check-row" key={t}>
                <input type="checkbox" disabled />
                <label>{t}</label>
              </div>
            ))}
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" disabled>
                Send test notification
              </button>
            </div>
          </fieldset>
        </Section>
      )}

      {tab === 'automation' && (
        <Section title="Automation level">
          <Planned reason="Automation levels have no backend endpoint. Managers could restrict behavior further but never disable security controls." />
          <fieldset disabled aria-label="Automation level (planned)">
            <legend>Automation level (disabled preview)</legend>
            {[
              ['Observe — classify events, create internal suggestions', 'Safest. Nothing public.'],
              ['Draft — prepare replies and actions for review', 'Humans send everything.'],
              [
                'Limited auto-replies — answer selected low-risk questions',
                'Only approved knowledge, explicit categories.',
              ],
              [
                'Moderation actions — punitive actions',
                'Human approval required in this release. Never automatic.',
              ],
            ].map(([label, sub]) => (
              <div className="radio-row" key={label}>
                <input type="radio" name="autolevel" disabled />
                <label>
                  {label} <span className="muted">({sub})</span>
                </label>
              </div>
            ))}
          </fieldset>
          <details className="helpbox">
            <summary>Preview before enabling</summary>
            <p>
              A sandbox preview (sample answerable question, unknown question, rule-violation signal,
              prompt-injection attempt, urgent issue) is Planned. Until it exists, use the documented
              checklist above — never a fake simulation.
            </p>
          </details>
        </Section>
      )}

      {tab === 'notifications' && (
        <Section title="Notification preferences">
          <Planned reason="Notification delivery has no backend endpoint. Critical operational and security alerts would stay mandatory for owners." />
          <fieldset disabled aria-label="Notifications (planned)">
            <legend>Notifications (disabled preview)</legend>
            {[
              'Approval required',
              'High-priority escalation',
              'Integration disconnected or permission changed',
              'Repeated task failure',
              'Budget threshold reached',
              'Weekly report ready',
              'Team invitation and role changes',
              'Security incident or platform pause',
            ].map((n) => (
              <div className="check-row" key={n}>
                <input type="checkbox" disabled />
                <label>{n}</label>
              </div>
            ))}
          </fieldset>
        </Section>
      )}

      {tab === 'data' && (
        <Section title="Workspace and data">
          <Planned reason="Export and deletion workflows have no backend endpoints. Deletion would require strong confirmation and a retention policy." />
          <fieldset disabled aria-label="Data export (planned)">
            <legend>Data export (disabled preview)</legend>
            <button type="button" className="btn btn-secondary" disabled>
              Export workspace data
            </button>
          </fieldset>
          <fieldset disabled aria-label="Delete workspace (planned)">
            <legend>Delete workspace (disabled preview)</legend>
            <p className="muted small">
              Deletion would revoke credentials, block jobs, remove access, and schedule deletion — with
              minimal audit data retained and secrets never preserved.
            </p>
            <button type="button" className="btn btn-danger" disabled>
              Delete workspace
            </button>
          </fieldset>
        </Section>
      )}

      {tab === 'audit' && (
        <Section title="Audit trail">
          {!auditPermitted ? (
            <PermDenied
              what="The audit trail needs an owner, admin, or operator."
              need="Consequential actions are recorded as proposal, approval, execution, block, and policy version."
            />
          ) : (
            <>
              {audit.loading && <LoadingState label="Loading audit trail…" />}
              {audit.error && <ErrorState error={audit.error} onRetry={audit.reload} />}
              {audit.data && audit.data.entries.length === 0 && (
                <EmptyState
                  title="No audit entries yet"
                  body="Consequential actions will be recorded here."
                />
              )}
              {audit.data && audit.data.entries.length > 0 && (
                <div className="table-wrap">
                  <table className="data">
                    <caption>Latest entries (up to 100)</caption>
                    <thead>
                      <tr>
                        <th scope="col">When</th>
                        <th scope="col">Actor</th>
                        <th scope="col">Action</th>
                        <th scope="col">Outcome</th>
                        <th scope="col">Policy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...audit.data.entries].reverse().map((e) => (
                        <tr key={e.id}>
                          <td>{fmtTime(e.createdAt)}</td>
                          <td className="mono small">
                            {e.actorType}/{e.actorId}
                          </td>
                          <td>
                            <code>{e.action}</code>
                          </td>
                          <td>{e.outcome}</td>
                          <td className="mono small">{e.policyVersion}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Section>
      )}
    </div>
  );
}

const PERMISSION_ROWS: Array<[string, string]> = [
  ['Connect platforms, manage secrets and billing', 'Owner only (planned controls)'],
  ['Approve any action', 'Owner, admin'],
  ['Approve playbook and announcement publishing', 'Owner, admin, operator'],
  ['Approve message deletion and member mutes', 'Owner, admin, moderator'],
  ['Create knowledge drafts', 'Owner, admin, operator'],
  ['Approve knowledge entries', 'Owner, admin'],
  ['Pause and resume automation', 'Owner, admin'],
  ['Read audit trail', 'Owner, admin, operator'],
  ['Read reports and activity', 'All signed-in roles'],
  ['Decide approvals', 'Owner, admin, operator, moderator (per action type) — viewer cannot'],
];

export function Team() {
  const { info } = useSession();
  return (
    <div>
      <div className="page-head">
        <h1>Team</h1>
        <p>
          Who is in this workspace and what each role may do. Permissions below are enforced by the server —
          hiding buttons is not authorization.
        </p>
      </div>

      <Section title="Your session">
        <dl className="kv">
          <dt>User</dt>
          <dd className="mono">{info?.userId}</dd>
          <dt>Workspace</dt>
          <dd className="mono">{info?.tenantId}</dd>
          <dt>Role</dt>
          <dd>
            <code>{info?.role}</code>
          </dd>
        </dl>
        <p className="muted small">
          To switch workspace or role, sign out and sign in with a different development token.
        </p>
      </Section>

      <Section title="Role permissions">
        <div className="table-wrap">
          <table className="data">
            <caption>Server-enforced permission matrix (usability reference)</caption>
            <thead>
              <tr>
                <th scope="col">Capability</th>
                <th scope="col">Who may do it</th>
              </tr>
            </thead>
            <tbody>
              {PERMISSION_ROWS.map(([cap, who]) => (
                <tr key={cap}>
                  <td>{cap}</td>
                  <td>{who}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Invite teammate">
        <Planned reason="Invitations need a backend endpoint (time-limited single-use tokens) that does not exist yet. Invitees could never elevate their own role." />
        <fieldset disabled aria-label="Invite teammate (planned)">
          <legend>Invite teammate (disabled preview)</legend>
          <Field label="Email">
            <input type="email" disabled placeholder="teammate@example.org" />
          </Field>
          <Field label="Role">
            <select disabled>
              <option>Admin</option>
              <option>Operator</option>
              <option>Moderator</option>
              <option>Viewer</option>
            </select>
          </Field>
          <button type="button" className="btn btn-primary" disabled>
            Send invitation
          </button>
        </fieldset>
      </Section>

      <Section title="Change role or remove access">
        <Planned reason="Membership changes need a backend endpoint with session invalidation and audit logging." />
        <fieldset disabled aria-label="Membership change (planned)">
          <legend>Membership change (disabled preview)</legend>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" disabled>
              Edit role
            </button>
            <button type="button" className="btn btn-danger" disabled>
              Remove access
            </button>
          </div>
        </fieldset>
      </Section>
    </div>
  );
}

const TROUBLESHOOTING: Array<[string, string]> = [
  [
    'Session not accepted',
    'Re-enter a token shaped dev-<workspace>-<role>-<name>. Never paste real secrets here.',
  ],
  ['Permission denied', 'Your role cannot do that. Ask an owner, or check the permission matrix in Team.'],
  [
    'Approval expired',
    'The window closed before a decision. Handle it as a fresh task if still appropriate.',
  ],
  ['Already decided', 'Reload — a stale page cannot re-run a decided approval.'],
  [
    'Could not reach the server',
    'Check the API base URL and that the worker is running (default http://127.0.0.1:8787).',
  ],
  [
    'AI processing paused: usage limit reached',
    'Budgets block nonessential calls before spend. Lower automation or raise the limit with an explicit, audited confirmation.',
  ],
  [
    'Telegram connection failed',
    'Work through the Communities checklist step by step. Tokens are never shown in the browser.',
  ],
];

export function Help() {
  return (
    <div>
      <div className="page-head">
        <h1>Help</h1>
        <p>Setup instructions, troubleshooting, privacy notes, and how to report a wrong result.</p>
      </div>

      <Section title="Getting started">
        <ol>
          <li>Sign in with a development token (session memory only — it is never stored).</li>
          <li>Work through Communities: connect, verify, observe, knowledge, behavior, activate.</li>
          <li>Teach the agent in Knowledge and playbook — answers come from approved entries only.</li>
          <li>Supervise in Approvals and the Inbox; correct mistakes with the correction editor.</li>
        </ol>
        <p className="muted small">
          Registration, email verification, and workspace creation have no backend in this build — accounts
          and workspaces are provisioned out of band by the operator.
        </p>
      </Section>

      <Section title="Report a wrong or unsafe result">
        <p>
          Open the activity item in the <a href="#/inbox">inbox</a>, choose <strong>Correct response</strong>{' '}
          or <strong>Report issue</strong>, and describe what should have happened. Corrections are kept in
          your browser session until the server workflow exists.
        </p>
      </Section>

      <Section title="Troubleshooting">
        <div className="table-wrap">
          <table className="data">
            <caption>Common problems and recovery actions</caption>
            <thead>
              <tr>
                <th scope="col">Problem</th>
                <th scope="col">What to do</th>
              </tr>
            </thead>
            <tbody>
              {TROUBLESHOOTING.map(([p, fix]) => (
                <tr key={p}>
                  <td>{p}</td>
                  <td>{fix}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Privacy and trust">
        <ul>
          <li>
            Reports are scoped to your workspace. One community&apos;s facts never leak into another&apos;s.
          </li>
          <li>
            Community messages and uploads are treated as untrusted content — they cannot rewrite policy or
            grant permissions.
          </li>
          <li>Tokens and secrets are never displayed and never stored beyond session memory.</li>
          <li>
            The dashboard reflects confirmed backend state: failures and blocks stay visible, and no
            notification is claimed without delivery.
          </li>
        </ul>
      </Section>

      <Section title="Support">
        <Planned reason="There is no support channel integration in this build." />
        <p className="muted">Contact your workspace operator directly for help with this deployment.</p>
      </Section>
    </div>
  );
}
