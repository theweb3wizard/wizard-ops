import { useState, type FormEvent } from 'react';
import type { ApiClient } from '../api';
import { canApproveKnowledge, canCreateKnowledge, useSession } from '../session';
import type { AssuranceResult } from '../types';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  Section,
  StatusBadge,
  useFetch,
} from '../ui';

const explain: Record<string, string> = {
  ambiguous_topic: 'This question matches multiple official topics. Ask the requester to clarify.',
  conflicting_revisions:
    'Multiple approved revisions apply now. Archive the superseded revision before drafting.',
  not_current: 'No unambiguous, approved revision is currently valid. Publish or approve a fresh revision.',
  invalid_fact: 'The registry contains a malformed official fact. Correct the registry before answering.',
  sensitive_request:
    'This request may contain secrets or untrusted instructions. Do not request credentials; escalate to a human.',
};
const date = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const initialDate = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 16);

export default function Assurance({ client }: { client: ApiClient }) {
  const { info, apiBase, token } = useSession();
  const role = info?.role ?? 'viewer';
  const reg = useFetch(() => client.assurance(), `assurance:${apiBase}:${token}`);
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<AssuranceResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [pending, setPending] = useState<{ id: string; title: string; action: 'approve' | 'archive' } | null>(
    null
  );
  const [form, setForm] = useState({
    topic: '',
    revision: '1',
    title: '',
    aliases: '',
    source: '',
    answer: '',
    from: initialDate(-1),
    until: initialDate(14),
  });

  async function preview(e: FormEvent) {
    e.preventDefault();
    setTesting(true);
    setError(null);
    setResult(null);
    try {
      setResult((await client.previewOfficial(question)).result);
    } catch (error) {
      setError(error);
    } finally {
      setTesting(false);
    }
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await client.createKnowledge({
        title: form.title.trim(),
        content: form.answer.trim(),
        category: 'official',
        officialFact: {
          topic: form.topic,
          revision: Number(form.revision),
          aliases: form.aliases
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          sourceUrl: form.source.trim(),
          effectiveAt: new Date(form.from + 'Z').getTime(),
          expiresAt: new Date(form.until + 'Z').getTime(),
        },
      });
      setNotice('Draft saved. An owner or admin must verify the source and approve it.');
      setShowCreate(false);
      setResult(null);
      reg.reload();
      setForm({
        topic: '',
        revision: '1',
        title: '',
        aliases: '',
        source: '',
        answer: '',
        from: initialDate(-1),
        until: initialDate(14),
      });
    } catch (error) {
      setError(error);
    } finally {
      setBusy(false);
    }
  }

  async function decide() {
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      if (pending.action === 'approve') await client.approveKnowledge(pending.id);
      else await client.archiveKnowledge(pending.id);
      setNotice(
        pending.action === 'approve'
          ? 'Revision approved. It applies only during its effective window, with no overlapping approved revisions.'
          : 'Revision archived. It is no longer eligible to answer.'
      );
      setPending(null);
      setResult(null);
      reg.reload();
    } catch (error) {
      setError(error);
      setPending(null);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="assurance-workspace">
      <header className="assurance-hero">
        <p className="eyebrow">CHANGE CONTROL / BETA</p>
        <h1>Official answer registry</h1>
        <p>
          One controlled source of truth for migrations, protocol upgrades, launches and incident updates.
          Verify once, review each delivery, and retire stale guidance before members receive it.
        </p>
        <div className="assurance-stats" aria-label="Registry overview">
          <div>
            <strong>{reg.data?.current ?? '—'}</strong>
            <span>Topics ready</span>
          </div>
          <div>
            <strong>{reg.data?.blocked ?? '—'}</strong>
            <span>Topics on hold</span>
          </div>
          <div>
            <strong>{reg.data?.entries.filter((e) => e.status === 'draft').length ?? '—'}</strong>
            <span>Draft revisions</span>
          </div>
        </div>
        <div className="btn-row">
          {canCreateKnowledge(role) && (
            <button type="button" className="btn btn-primary" onClick={() => setShowCreate(!showCreate)}>
              {showCreate ? 'Close form' : 'New revision'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              reg.reload();
              setResult(null);
            }}
          >
            Refresh registry
          </button>
        </div>
      </header>
      <Notice message={notice} />
      {error ? <ErrorState error={error} /> : null}
      {reg.loading && <LoadingState label="Checking approved revisions…" />}
      {reg.error && <ErrorState error={reg.error} onRetry={reg.reload} />}
      {reg.data?.invalid && (
        <p role="alert" className="alert alert-error">
          A record is malformed. Official answer resolution is held until someone corrects the data.
        </p>
      )}
      {showCreate && (
        <Section title="Create an immutable revision">
          <p className="muted small">
            An official answer is delivered verbatim. Never insert links in the answer; provide one
            human-verified official HTTPS source below. All dates are UTC.
          </p>
          <form onSubmit={create} className="assurance-form">
            <div className="assurance-grid">
              <Field label="Topic key" hint="Lowercase words and hyphens, e.g. staking-migration">
                <input
                  required
                  pattern="[a-z0-9][a-z0-9-]{0,63}"
                  value={form.topic}
                  onChange={(e) => setForm({ ...form, topic: e.target.value })}
                />
              </Field>
              <Field label="Revision">
                <input
                  required
                  min="1"
                  step="1"
                  type="number"
                  value={form.revision}
                  onChange={(e) => setForm({ ...form, revision: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Internal title">
              <input
                required
                maxLength={200}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </Field>
            <Field
              label="Matching phrases"
              hint="One explicit phrase per line. These route the question to this topic, not to an LLM."
            >
              <textarea
                required
                maxLength={960}
                rows={3}
                value={form.aliases}
                onChange={(e) => setForm({ ...form, aliases: e.target.value })}
              />
            </Field>
            <Field
              label="Approved answer"
              hint="Exact text, 2,400 characters max. Never request personal credentials."
            >
              <textarea
                required
                maxLength={2400}
                rows={4}
                value={form.answer}
                onChange={(e) => setForm({ ...form, answer: e.target.value })}
              />
            </Field>
            <Field label="Official source URL">
              <input
                required
                type="url"
                maxLength={1000}
                placeholder="https://docs.example.org/update"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
              />
            </Field>
            <div className="assurance-grid">
              <Field label="Effective from (UTC)">
                <input
                  type="datetime-local"
                  required
                  value={form.from}
                  onChange={(e) => setForm({ ...form, from: e.target.value })}
                />
              </Field>
              <Field label="Expires at (UTC)">
                <input
                  type="datetime-local"
                  required
                  value={form.until}
                  onChange={(e) => setForm({ ...form, until: e.target.value })}
                />
              </Field>
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save draft revision'}
            </button>
          </form>
        </Section>
      )}
      <Section title="Test an answer before delivery">
        <p className="muted small">Read-only preview. Nothing is sent to Telegram and no model runs.</p>
        <form onSubmit={preview} className="assurance-form assurance-query">
          <Field label="Support question">
            <input
              maxLength={4000}
              required
              value={question}
              placeholder="Where do I find migration instructions?"
              onChange={(e) => {
                setQuestion(e.target.value);
                setResult(null);
              }}
            />
          </Field>
          <button type="submit" className="btn btn-primary" disabled={testing || !question.trim()}>
            {testing ? 'Checking…' : 'Resolve against registry'}
          </button>
        </form>
        {result && (
          <div className={`assurance-result${result.status === 'ready' ? '' : ' is-held'}`} role="status">
            {result.status === 'ready' ? (
              <>
                <StatusBadge Tone="ok" label="Ready for human review" />
                <h3>
                  {result.evidence.topic} / R{result.evidence.revision}
                </h3>
                <pre>{result.text}</pre>
                <p className="muted small">
                  Evidence: version {result.evidence.version} • valid until {date(result.evidence.expiresAt)}.
                  This preview is not authorization to send.
                </p>
              </>
            ) : (
              <>
                <StatusBadge Tone="warn" label="Hold — no answer" />
                <p>
                  {result.status === 'unmatched'
                    ? 'No official topic matches. Route to a human rather than guessing.'
                    : (explain[result.reason] ?? result.reason)}
                </p>
              </>
            )}
          </div>
        )}
      </Section>
      <Section title="Revision ledger">
        {reg.data && reg.data.entries.length === 0 && (
          <EmptyState
            title="No official revisions yet"
            body="Create a first revision and approve it as an owner or admin. Only then will matching questions resolve."
          />
        )}
        {reg.data?.topics.map((t) => (
          <div className="assurance-topic" key={t.topic}>
            <strong>{t.topic}</strong>
            <StatusBadge
              Tone={t.status === 'ready' ? 'ok' : 'warn'}
              label={t.status === 'ready' ? `R${t.evidence?.revision} current` : 'Hold'}
            />
            {t.reason && <span className="small muted">{explain[t.reason] ?? t.reason}</span>}
          </div>
        ))}
        <ul className="card-list">
          {reg.data?.entries
            .slice()
            .sort((a, b) => (b.officialFact?.revision ?? 0) - (a.officialFact?.revision ?? 0))
            .map((entry) => (
              <li className="card assurance-entry" key={entry.id}>
                <div className="entry-head">
                  <h3>{entry.title}</h3>
                  <StatusBadge
                    Tone={
                      entry.status === 'approved'
                        ? entry.officialFact?.expiresAt && entry.officialFact.expiresAt <= Date.now()
                          ? 'warn'
                          : entry.officialFact?.effectiveAt && entry.officialFact.effectiveAt > Date.now()
                            ? 'info'
                            : 'ok'
                        : 'muted'
                    }
                    label={
                      entry.status === 'approved' &&
                      entry.officialFact?.expiresAt &&
                      entry.officialFact.expiresAt <= Date.now()
                        ? 'Approved · expired'
                        : entry.status === 'approved' &&
                            entry.officialFact?.effectiveAt &&
                            entry.officialFact.effectiveAt > Date.now()
                          ? 'Approved · scheduled'
                          : entry.status
                    }
                  />
                </div>
                {entry.officialFact && (
                  <>
                    <p className="small mono">
                      {entry.officialFact.topic} • revision {entry.officialFact.revision}
                    </p>
                    <p className="small">
                      Effective {date(entry.officialFact.effectiveAt)} → {date(entry.officialFact.expiresAt)}
                    </p>
                    <p className="small">Source: {entry.officialFact.sourceUrl}</p>
                  </>
                )}
                <p>{entry.content}</p>
                <div className="btn-row">
                  {canApproveKnowledge(role) && entry.status === 'draft' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setPending({ id: entry.id, title: entry.title, action: 'approve' })}
                    >
                      Review and approve
                    </button>
                  )}
                  {canApproveKnowledge(role) && entry.status !== 'archived' && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setPending({ id: entry.id, title: entry.title, action: 'archive' })}
                    >
                      Archive revision
                    </button>
                  )}
                </div>
              </li>
            ))}
        </ul>
      </Section>
      {pending && (
        <ConfirmDialog
          title={pending.action === 'approve' ? 'Approve this official revision?' : 'Archive this revision?'}
          body={
            <p>
              {pending.title}.{' '}
              {pending.action === 'approve'
                ? 'By confirming you attest the exact answer and source are your official guidance. Overlaps are blocked.'
                : 'This removes it from eligible answers. Historical matching phrases are retained to fail closed.'}
            </p>
          }
          confirmLabel={
            busy ? 'Saving…' : pending.action === 'approve' ? 'Confirm source and approve' : 'Archive now'
          }
          onConfirm={() => void decide()}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
