import { useMemo, useState } from 'react';
import type { ApiClient } from '../api';
import { useSession } from '../session';
import { CORRECTION_REASONS, useLocal } from '../local';
import type { TaskState, TaskSummary } from '../types';
import { TaskStateBadge } from './Home';
import {
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  Planned,
  Section,
  StatusBadge,
  fmtTime,
  useFetch,
} from '../ui';

const STATES: Array<TaskState | 'all'> = [
  'all',
  'received',
  'queued',
  'processing',
  'needs_approval',
  'retry_wait',
  'completed',
  'ignored',
  'rejected',
  'failed',
];

const STATE_HELP: Record<string, string> = {
  received: 'Accepted by intake and waiting to be queued.',
  queued: 'Waiting for a worker to pick it up.',
  processing: 'Being handled now.',
  needs_approval: 'Waiting for a human decision before anything consequential runs.',
  retry_wait: 'A transient problem occurred; retry is scheduled within limits.',
  completed: 'Finished and recorded.',
  ignored: 'Deliberately left silent — often correct (out of scope, duplicate, no safe answer).',
  rejected: 'A human rejected the proposed action. Nothing was sent.',
  failed: 'Gave up after bounded retries. Needs operator review.',
};

export default function Inbox({ client }: { client: ApiClient }) {
  const { apiBase, token } = useSession();
  const key = `${apiBase}::${token}`;
  const { corrections, issues, addIssue, gaps, resolveGap } = useLocal();

  const [tab, setTab] = useState<'activity' | 'gaps' | 'notes'>('activity');
  const [filter, setFilter] = useState<(typeof STATES)[number]>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const tasks = useFetch(() => client.tasks(filter === 'all' ? undefined : filter), `tasks-${filter}-${key}`);

  const list = useMemo(
    () => [...(tasks.data?.tasks ?? [])].sort((a, b) => b.createdAt - a.createdAt),
    [tasks.data]
  );
  const selected = list.find((t) => t.id === selectedId) ?? null;
  const unresolvedGaps = useMemo(
    () =>
      (tasks.data?.tasks ?? []).filter(
        (t) => (t.state === 'failed' || t.state === 'ignored') && !gaps.some((g) => g.taskId === t.id)
      ),
    [tasks.data, gaps]
  );

  return (
    <div>
      <div className="page-head">
        <h1>Inbox and activity</h1>
        <p>
          Events, drafts, replies, escalations, ignored messages, and failures. Silence is often correct — the
          detail panel explains why nothing was sent.
        </p>
      </div>

      <Notice message={notice} />

      <div className="tabs" role="tablist" aria-label="Inbox sections">
        {(
          [
            ['activity', 'Activity'],
            ['gaps', `Knowledge gaps${unresolvedGaps.length > 0 ? ` (${unresolvedGaps.length})` : ''}`],
            [
              'notes',
              `Session notes${corrections.length + issues.length > 0 ? ` (${corrections.length + issues.length})` : ''}`,
            ],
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

      {tab === 'activity' && (
        <>
          <Section title="Filter">
            <Field label="Task state">
              <select
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as (typeof STATES)[number]);
                  setSelectedId(null);
                }}
              >
                {STATES.map((s) => (
                  <option key={s} value={s}>
                    {s === 'all' ? 'All states' : s.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </Field>
            <p className="muted small">{filter === 'all' ? 'Showing every state.' : STATE_HELP[filter]}</p>
          </Section>

          {tasks.loading && <LoadingState label="Loading activity…" />}
          {tasks.error && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
          {tasks.data && list.length === 0 && (
            <EmptyState
              title={filter === 'all' ? 'No activity yet' : `Nothing ${filter.replace('_', ' ')}`}
              body="New Telegram events will appear here as tasks."
              action={
                <button type="button" className="btn btn-secondary" onClick={tasks.reload}>
                  Reload
                </button>
              }
            />
          )}
          {list.length > 0 && (
            <ul className="card-list">
              {list.map((t) => (
                <li key={t.id} className="card">
                  <h3>
                    Task <code>{t.id.slice(0, 8)}</code>
                  </h3>
                  <div className="meta-row">
                    <TaskStateBadge state={t.state} />
                    <span>
                      Attempts: <span className="num">{t.attempts}</span>
                    </span>
                    <span>{fmtTime(t.createdAt)}</span>
                    {t.errorCode && (
                      <span>
                        Reason: <code>{t.errorCode}</code>
                      </span>
                    )}
                  </div>
                  <div className="card-actions">
                    <button type="button" className="btn btn-secondary" onClick={() => setSelectedId(t.id)}>
                      Open detail
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {selected && (
            <TaskDetail
              task={selected}
              onClose={() => setSelectedId(null)}
              onCorrection={(taskId, original) => {
                setSelectedId(null);
                setTab('notes');
                setNotice(
                  `Correction draft opened for task ${taskId.slice(0, 8)}. Fill in the corrected response below — the current text is shown as “${original}”.`
                );
              }}
              onIssue={(taskId) => {
                addIssue({ taskId, summary: `Flagged from inbox on ${new Date().toLocaleString()}` });
                setNotice(`Issue report for task ${taskId.slice(0, 8)} kept in this browser session.`);
              }}
            />
          )}
        </>
      )}

      {tab === 'gaps' && (
        <Section title="Knowledge gaps">
          <p className="muted">
            Candidate gaps are failed or ignored tasks — questions with no approved answer, or conflicting
            sources. The backend has no gaps endpoint, so resolutions below are tracked in this browser
            session; adding a real answer goes through the knowledge API.
          </p>
          {tasks.loading && <LoadingState label="Loading candidates…" />}
          {tasks.error && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
          {tasks.data && unresolvedGaps.length === 0 && (
            <EmptyState
              title="No open gaps"
              body="Failed or ignored tasks needing answers will appear here."
            />
          )}
          {unresolvedGaps.length > 0 && (
            <ul className="card-list">
              {unresolvedGaps.map((t) => (
                <GapCard
                  key={t.id}
                  task={t}
                  onResolve={(action, detail) => {
                    resolveGap({ taskId: t.id, action, detail });
                    setNotice(
                      `Gap for task ${t.id.slice(0, 8)} marked ${action.replace('_', ' ')} (session only).`
                    );
                  }}
                />
              ))}
            </ul>
          )}
          {gaps.length > 0 && (
            <>
              <h3>Resolved this session</h3>
              <ul className="card-list">
                {gaps.map((g) => (
                  <li key={g.taskId} className="card">
                    <div className="meta-row">
                      <code>{g.taskId.slice(0, 8)}</code>
                      <StatusBadge Tone="ok" label={g.action.replace('_', ' ')} />
                      <span>{fmtTime(g.createdAt)}</span>
                    </div>
                    <p className="small">{g.detail}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Section>
      )}

      {tab === 'notes' && <CorrectionNotes onDone={(msg) => setNotice(msg)} />}
    </div>
  );
}

/* ---------- detail ---------- */

function TaskDetail({
  task,
  onClose,
  onCorrection,
  onIssue,
}: {
  task: TaskSummary;
  onClose: () => void;
  onCorrection: (taskId: string, original: string) => void;
  onIssue: (taskId: string) => void;
}) {
  const described = task.errorCode ?? 'no safe answer found';
  return (
    <Section title={`Task ${task.id.slice(0, 8)}`}>
      <dl className="kv">
        <dt>Full id</dt>
        <dd className="mono">{task.id}</dd>
        <dt>State</dt>
        <dd>
          <TaskStateBadge state={task.state} />
        </dd>
        <dt>What this means</dt>
        <dd>{STATE_HELP[task.state]}</dd>
        <dt>Attempts</dt>
        <dd className="num">{task.attempts}</dd>
        <dt>Outcome reason</dt>
        <dd>
          <code>{described}</code>
        </dd>
        <dt>Recorded</dt>
        <dd>{fmtTime(task.createdAt)}</dd>
      </dl>
      {task.state === 'ignored' && (
        <div className="alert alert-info">
          <p className="alert-title">Why no response?</p>
          <p>
            Silence may be correct: outside enabled scope, not directly mentioned, a duplicate event, or no
            safe answer found. The API does not expose message bodies, so review the reason code rather than
            the original text.
          </p>
        </div>
      )}
      <div className="alert alert-info">
        <p className="alert-title">Limited detail in this build</p>
        <p>
          The tasks endpoint exposes state, attempts, reason, and time — not message text, drafts, or send
          status. Full context, sources, and usage per task are Planned.
        </p>
      </div>
      <div className="btn-row">
        <button type="button" className="btn btn-secondary" onClick={() => onCorrection(task.id, described)}>
          Correct response
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => onIssue(task.id)}>
          Report issue
        </button>
        <a className="btn btn-secondary" href={`#/knowledge?fromTask=${encodeURIComponent(task.id)}`}>
          Add missing knowledge
        </a>
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Close detail
        </button>
      </div>
    </Section>
  );
}

/* ---------- gaps ---------- */

function GapCard({
  task,
  onResolve,
}: {
  task: TaskSummary;
  onResolve: (action: 'answered' | 'linked' | 'not_answerable' | 'dismissed', detail: string) => void;
}) {
  const [linkId, setLinkId] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  return (
    <li className="card">
      <h3>
        Task <code>{task.id.slice(0, 8)}</code> — <TaskStateBadge state={task.state} />
      </h3>
      <p className="muted small">
        Reason: <code>{task.errorCode ?? 'no safe answer found'}</code> · {fmtTime(task.createdAt)}
      </p>
      <div className="card-actions">
        <a className="btn btn-primary" href={`#/knowledge?fromTask=${encodeURIComponent(task.id)}`}>
          Add answer
        </a>
      </div>
      <Field
        label="Link an existing approved entry"
        hint="Enter the entry id from Knowledge. Tracked in this session."
        error={linkError}
      >
        <input
          type="text"
          value={linkId}
          onChange={(e) => {
            setLinkId(e.target.value);
            setLinkError(null);
          }}
          placeholder="kb-…"
        />
      </Field>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            if (!linkId.trim()) {
              setLinkError('Enter an entry id first — nothing was recorded.');
              return;
            }
            onResolve('linked', `Linked to entry ${linkId.trim()} (session only).`);
          }}
        >
          Link existing entry
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onResolve('not_answerable', 'Marked not answerable by a reviewer (session only).')}
        >
          Mark not answerable
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onResolve('dismissed', 'Dismissed by a reviewer (session only).')}
        >
          Dismiss
        </button>
      </div>
    </li>
  );
}

/* ---------- correction editor + session notes ---------- */

function CorrectionNotes({ onDone }: { onDone: (msg: string) => void }) {
  const { corrections, addCorrection, issues } = useLocal();
  const [original, setOriginal] = useState('');
  const [corrected, setCorrected] = useState('');
  const [reason, setReason] = useState(CORRECTION_REASONS[0].value);
  const [scope, setScope] = useState<'once' | 'suggest_rule' | 'update_entry'>('once');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ original?: string; corrected?: string }>({});

  function submit() {
    const e: typeof errors = {};
    if (!original.trim()) e.original = 'Describe or paste the original response — nothing was recorded.';
    if (!corrected.trim()) e.corrected = 'Enter the corrected response — nothing was recorded.';
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    addCorrection({
      taskId: 'manual',
      original: original.trim(),
      corrected: corrected.trim(),
      reason,
      scope,
      note: note.trim(),
    });
    setOriginal('');
    setCorrected('');
    setNote('');
    setErrors({});
    onDone('Correction recorded in this browser session. One correction is not proof of learning.');
  }

  return (
    <>
      <Section title="Correction editor">
        <p className="muted">
          Show the original and corrected response side by side, pick a reason, and choose scope. The backend
          has no corrections endpoint yet, so submissions are kept in this browser session and listed below —
          they do not change the playbook.
        </p>
        <Field label="Original response" error={errors.original ?? null}>
          <textarea value={original} onChange={(e) => setOriginal(e.target.value)} rows={4} />
        </Field>
        <Field label="Corrected response" error={errors.corrected ?? null}>
          <textarea value={corrected} onChange={(e) => setCorrected(e.target.value)} rows={4} />
        </Field>
        <Field label="Reason">
          <select value={reason} onChange={(e) => setReason(e.target.value)}>
            {CORRECTION_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <fieldset>
          <legend>Scope</legend>
          {(
            [
              ['once', 'This response only'],
              ['suggest_rule', 'Suggest a rule for this community'],
              ['update_entry', 'Update an existing FAQ or playbook entry'],
            ] as const
          ).map(([v, label]) => (
            <div className="radio-row" key={v}>
              <input
                type="radio"
                id={`scope-${v}`}
                name="corr-scope"
                checked={scope === v}
                onChange={() => setScope(v)}
              />
              <label htmlFor={`scope-${v}`}>{label}</label>
            </div>
          ))}
        </fieldset>
        <Field label="Explanation (optional)">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </Field>
        <div className="btn-row">
          <button type="button" className="btn btn-primary" onClick={submit}>
            Submit correction (session only)
          </button>
        </div>
        <Planned reason="A real correction-to-competence loop (proposals, approvals, versioned playbook changes) needs backend endpoints that do not exist yet." />
      </Section>

      <Section title="Corrections this session">
        {corrections.length === 0 ? (
          <EmptyState
            title="No corrections yet"
            body="Submitted corrections will be listed here until you sign out."
          />
        ) : (
          <ul className="card-list">
            {corrections.map((c) => (
              <li key={c.id} className="card">
                <div className="meta-row">
                  <StatusBadge Tone="info" label={c.reason.replace('_', ' ')} />
                  <StatusBadge Tone="muted" label={c.scope.replace('_', ' ')} />
                  <span>{fmtTime(c.createdAt)}</span>
                </div>
                <p className="small">
                  <strong>Was:</strong> {c.original}
                </p>
                <p className="small">
                  <strong>Should be:</strong> {c.corrected}
                </p>
                {c.note && <p className="small muted">{c.note}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Issue reports this session">
        {issues.length === 0 ? (
          <EmptyState
            title="No issue reports"
            body="Use Report issue on any activity item to flag a wrong or unsafe result."
          />
        ) : (
          <ul className="card-list">
            {issues.map((i) => (
              <li key={i.id} className="card">
                <div className="meta-row">
                  <code>{i.taskId.slice(0, 8)}</code>
                  <span>{fmtTime(i.createdAt)}</span>
                </div>
                <p className="small">{i.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
