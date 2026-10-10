import { useMemo, useState } from 'react';
import type { ApiClient } from '../api';
import { canApproveKnowledge, canCreateKnowledge, useSession } from '../session';
import type { KnowledgeEntry, Role } from '../types';
import {
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  PermDenied,
  Planned,
  Section,
  StatusBadge,
  fmtTime,
  useFetch,
} from '../ui';

const CATEGORIES = ['general', 'faq', 'rule', 'overview', 'links', 'tone', 'escalation'];

export default function Knowledge({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const hash = window.location.hash;
  const fromTask = hash.includes('fromTask=') ? (hash.split('fromTask=')[1]?.split('&')[0] ?? '') : '';

  const entries = useFetch(() => client.knowledge(), `kb${key}`);
  const [tab, setTab] = useState<'entries' | 'add' | 'faq' | 'rules' | 'versions'>('entries');
  const [notice, setNotice] = useState<string | null>(null);

  const role = info?.role ?? 'viewer';
  const list = useMemo(
    () => [...(entries.data?.entries ?? [])].sort((a, b) => b.updatedAt - a.updatedAt),
    [entries.data]
  );

  return (
    <div>
      <div className="page-head">
        <h1>Knowledge and playbook</h1>
        <p>
          Approved facts, FAQs, rules, and tone the agent may use. Project answers must come from approved
          entries in this workspace — anything else is escalated, never invented.
        </p>
      </div>

      <Notice message={notice} />

      <div className="tabs" role="tablist" aria-label="Knowledge sections">
        {(
          [
            ['entries', `Entries${entries.data ? ` (${list.length})` : ''}`],
            ['add', 'Add knowledge'],
            ['faq', 'FAQs'],
            ['rules', 'Rules'],
            ['versions', 'History and rollback'],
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

      {tab === 'entries' && (
        <Section title="Approved entries">
          {entries.loading && <LoadingState label="Loading entries…" />}
          {entries.error && <ErrorState error={entries.error} onRetry={entries.reload} />}
          {entries.data && list.length === 0 && (
            <EmptyState
              title="No approved entries yet"
              body="Add the first facts, then have an owner or admin approve them. Drafts are not listed by the API until approved."
              action={
                canCreateKnowledge(role) ? (
                  <button type="button" className="btn btn-primary" onClick={() => setTab('add')}>
                    Add knowledge
                  </button>
                ) : undefined
              }
            />
          )}
          {list.length > 0 && (
            <>
              <div className="btn-row">
                <button type="button" className="btn btn-secondary" onClick={entries.reload}>
                  Reload
                </button>
              </div>
              <ul className="card-list">
                {list.map((e) => (
                  <EntryCard key={e.id} entry={e} />
                ))}
              </ul>
            </>
          )}
          <Planned reason="Importing links and files has no backend endpoint in this build." />
          <fieldset disabled aria-label="Import (planned)">
            <legend>Import (disabled preview)</legend>
            <button type="button" className="btn btn-secondary" disabled>
              Import links or files
            </button>
          </fieldset>
        </Section>
      )}

      {(tab === 'add' || tab === 'faq' || tab === 'rules') && (
        <KnowledgeForm
          client={client}
          role={role}
          preset={tab === 'faq' ? 'faq' : tab === 'rules' ? 'rule' : 'general'}
          fromTask={fromTask}
          onSaved={(msg) => {
            setNotice(msg);
            entries.reload();
            setTab('entries');
          }}
        />
      )}

      {tab === 'versions' && (
        <Section title="Version history and rollback">
          <Planned reason="Version listing, rollback, and playbook proposals have no backend endpoints in this build. The server keeps append-only history — rollback would create a new version, never rewrite history." />
          <fieldset disabled aria-label="History and rollback (planned)">
            <legend>History and rollback (disabled preview)</legend>
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" disabled>
                View version history
              </button>
              <button type="button" className="btn btn-secondary" disabled>
                Roll back to a prior version
              </button>
              <button type="button" className="btn btn-secondary" disabled>
                Review playbook change
              </button>
            </div>
          </fieldset>
          <p className="muted small">
            Corrections that suggest reusable changes are kept in your browser session under Inbox → Session
            notes until this workflow exists on the server.
          </p>
        </Section>
      )}
    </div>
  );
}

function EntryCard({ entry: e }: { entry: KnowledgeEntry }) {
  return (
    <li className="card">
      <h3>{e.title}</h3>
      <div className="meta-row">
        <StatusBadge Tone={e.status === 'approved' ? 'ok' : 'muted'} label={e.status} />
        <span>
          Category: <code>{e.category}</code>
        </span>
        <span>
          Version <span className="num">{e.version}</span>
        </span>
        <span>Updated {fmtTime(e.updatedAt)}</span>
      </div>
      <p className="small">{e.content}</p>
      <p className="muted small">
        Source: {e.source}
        {e.createdBy ? ` · by ${e.createdBy}` : ''}
      </p>
    </li>
  );
}

function KnowledgeForm({
  client,
  role,
  preset,
  fromTask,
  onSaved,
}: {
  client: ApiClient;
  role: Role;
  preset: string;
  fromTask: string;
  onSaved: (msg: string) => void;
}) {
  const [title, setTitle] = useState(fromTask ? `Answer for task ${fromTask.slice(0, 8)}` : '');
  const [category, setCategory] = useState(preset);
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState<{ title?: string; content?: string }>({});
  const [error, setError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);

  const mayCreate = canCreateKnowledge(role);
  const mayApprove = canApproveKnowledge(role);

  const heading = preset === 'faq' ? 'Add FAQ' : preset === 'rule' ? 'Add community rule' : 'Add knowledge';
  const intro =
    preset === 'faq'
      ? 'Enter the question or intent and the approved answer. New entries start as drafts; approved FAQs may later be eligible for automatic sending.'
      : preset === 'rule'
        ? 'Enter the rule text, what counts as a violation, and the recommended human response. Rules surface possible violations — punitive action always needs human approval.'
        : 'Project-specific answers should come from information your team approves.';

  async function save() {
    const e: typeof errors = {};
    if (!title.trim()) e.title = 'Give the entry a title — nothing was saved.';
    if (!content.trim()) e.content = 'Enter the approved content — nothing was saved.';
    if (content.length > 8000) e.content = 'Content exceeds 8,000 characters — shorten it and save again.';
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const res = await client.createKnowledge({ title: title.trim(), content: content.trim(), category });
      setCreatedId(res.entry.id);
      setTitle('');
      setContent('');
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  async function approveNow() {
    if (!createdId) return;
    setApproving(true);
    setError(null);
    try {
      await client.approveKnowledge(createdId);
      setCreatedId(null);
      onSaved('Entry approved. It now appears in the approved list.');
    } catch (err) {
      setError(err);
    } finally {
      setApproving(false);
    }
  }

  if (!mayCreate) {
    return (
      <Section title={heading}>
        <PermDenied
          what="Adding knowledge needs an owner, admin, or operator."
          need="Your role can read approved entries but cannot add new ones."
        />
      </Section>
    );
  }

  return (
    <Section title={heading}>
      <p className="muted">{intro}</p>
      {fromTask && (
        <p className="small">
          Linked task: <code>{fromTask.slice(0, 8)}</code> (from the inbox gap queue).
        </p>
      )}
      {error ? <ErrorState error={error} /> : null}
      {createdId ? (
        <div className="alert alert-ok">
          <p className="alert-title">Saved as a draft</p>
          <p>
            The API lists approved entries only, so your draft is not in the list yet
            {mayApprove ? ' — approve it now to publish.' : ' — ask an owner or admin to approve it.'}
          </p>
          <div className="btn-row">
            {mayApprove && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={approving}
                onClick={() => void approveNow()}
              >
                {approving ? 'Approving…' : 'Approve now'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setCreatedId(null);
                onSaved(
                  mayApprove
                    ? 'Draft saved. Approve it from the confirmation above, or find it in the approved list after approval.'
                    : 'Draft saved. Ask an owner or admin to approve it.'
                );
              }}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <>
          <Field label="Title" error={errors.title ?? null}>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </Field>
          <Field
            label="Category"
            hint={
              preset !== 'general' ? `Preset to ${preset} for this editor; change it if needed.` : undefined
            }
          >
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={
              preset === 'faq'
                ? 'Approved answer'
                : preset === 'rule'
                  ? 'Rule text, examples, and recommended response'
                  : 'Content'
            }
            hint={`${content.length} of 8,000 characters.`}
            error={errors.content ?? null}
          >
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={6} />
          </Field>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save draft'}
            </button>
          </div>
          <p className="muted small">
            Source is recorded as “manager”. Review reminders and last-verified dates are Planned — there is
            no field for them on the server yet.
          </p>
        </>
      )}
    </Section>
  );
}
