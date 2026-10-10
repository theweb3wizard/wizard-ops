import { useState } from 'react';
import type { ApiClient } from '../api';
import { canPause, useSession } from '../session';
import {
  ConfirmDialog,
  ErrorState,
  LoadingState,
  Notice,
  PermDenied,
  Planned,
  Section,
  StatusBadge,
  deriveMode,
  useFetch,
} from '../ui';

const STEPS = [
  {
    id: 'connect',
    title: 'Connect Telegram',
    body: 'Add the bot to your group. The backend has no connect endpoint yet, so this step is tracked here.',
  },
  {
    id: 'verify',
    title: 'Verify community and permissions',
    body: 'Confirm the group and check real bot permissions.',
  },
  {
    id: 'observe',
    title: 'Choose what to observe',
    body: 'Pick event categories. Saved in this browser session until a settings endpoint exists.',
  },
  {
    id: 'knowledge',
    title: 'Add knowledge',
    body: 'Approved facts the agent may use. Fully working below via the knowledge API.',
  },
  {
    id: 'behavior',
    title: 'Set behavior and boundaries',
    body: 'Response style, escalation, automation level — planned settings.',
  },
  {
    id: 'activate',
    title: 'Review and activate',
    body: 'Check the live workspace state, then resume from pause.',
  },
] as const;

type StepId = (typeof STEPS)[number]['id'];

const CATEGORIES = [
  'Member questions and repeated support requests',
  'New-member welcomes and rule reminders',
  'Potential rule violations for moderator review',
  'Requests needing a human',
  'Periodic summaries and reports',
];

export default function Connect({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const status = useFetch(() => client.status(), `status${key}`);
  const knowledge = useFetch(() => client.knowledge(), `kb${key}`);

  const [done, setDone] = useState<Set<StepId>>(new Set());
  const [current, setCurrent] = useState<StepId>('connect');
  const [observed, setObserved] = useState<Set<string>>(new Set([CATEGORIES[0]]));
  const [confirming, setConfirming] = useState<'pause' | 'resume' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [acting, setActing] = useState(false);

  const role = info?.role ?? 'viewer';
  const mayPause = canPause(role);

  function markDone(id: StepId) {
    setDone((prev) => new Set(prev).add(id));
    const idx = STEPS.findIndex((s) => s.id === id);
    if (idx >= 0 && idx + 1 < STEPS.length) setCurrent(STEPS[idx + 1].id);
  }

  function toggleCategory(c: string) {
    setObserved((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      return next;
    });
  }

  async function doPauseToggle(paused: boolean) {
    setActing(true);
    setNotice(null);
    setActionError(null);
    try {
      if (paused) {
        await client.resume();
        setNotice('Automation resumed. The workspace returns to its configured behavior only.');
      } else {
        await client.pause();
        setNotice('Automation paused. New side effects stop immediately.');
      }
      setConfirming(null);
      status.reload();
    } catch (e) {
      setActionError(e);
      setConfirming(null);
    } finally {
      setActing(false);
    }
  }

  const st = status.data;
  const approvedCount = knowledge.data?.entries.length ?? 0;

  return (
    <div>
      <div className="page-head">
        <h1>Communities</h1>
        <p>
          Connect a Telegram group, verify it, choose what the workspace pays attention to, and manage the
          connection. Live state comes from the server; setup steps without a backend endpoint are marked
          Planned.
        </p>
      </div>

      <Notice message={notice} />
      {actionError ? <ErrorState error={actionError} /> : null}

      <Section title="Connection state">
        {status.loading && !st && <LoadingState label="Checking connection…" />}
        {status.error && !st && <ErrorState error={status.error} onRetry={status.reload} />}
        {st && (
          <>
            <dl className="kv">
              <dt>Workspace</dt>
              <dd className="mono">{st.tenantId}</dd>
              <dt>Mode</dt>
              <dd>
                <StatusBadge Tone={deriveMode(st).Tone} label={deriveMode(st).label} />
              </dd>
              <dt>Automation</dt>
              <dd>
                {st.paused ? (
                  <StatusBadge Tone="warn" label="Paused" />
                ) : (
                  <StatusBadge Tone="ok" label="Running configured behavior" />
                )}
              </dd>
              <dt>Platform hold</dt>
              <dd>
                {st.globalKilled ? (
                  <StatusBadge Tone="bad" label="Active — side effects blocked" />
                ) : (
                  <StatusBadge Tone="muted" label="None" />
                )}
              </dd>
              <dt>Approved knowledge</dt>
              <dd className="num">{knowledge.data ? approvedCount : '…'}</dd>
            </dl>
            <div className="btn-row">
              <button type="button" className="btn btn-secondary" onClick={status.reload}>
                Check connection again
              </button>
              {mayPause ? (
                <button
                  type="button"
                  className={st.paused ? 'btn btn-primary' : 'btn btn-secondary'}
                  disabled={acting}
                  onClick={() => setConfirming(st.paused ? 'resume' : 'pause')}
                >
                  {st.paused ? 'Resume allowed behavior' : 'Pause automation'}
                </button>
              ) : (
                <PermDenied
                  what="Pause and resume need an owner or admin."
                  need="Your role can inspect but not change automation state."
                />
              )}
            </div>
            {confirming && st && (
              <ConfirmDialog
                title={confirming === 'pause' ? 'Pause automation?' : 'Resume allowed behavior?'}
                body={
                  <p>
                    {confirming === 'pause'
                      ? 'New side effects stop immediately. Queued work cannot bypass the pause later.'
                      : 'Returns only to the configured behavior, never to unrestricted operation.'}
                  </p>
                }
                confirmLabel={confirming === 'pause' ? 'Pause now' : 'Resume now'}
                danger={confirming === 'pause'}
                onConfirm={() => void doPauseToggle(st.paused)}
                onCancel={() => setConfirming(null)}
              />
            )}
          </>
        )}
      </Section>

      <Section title="Setup checklist">
        <p className="muted small">
          Progress is tracked in this browser session. The workspace stays inactive while setup is incomplete
          — starting observation alone sends no public message.
        </p>
        <ol className="steps">
          {STEPS.map((s) => (
            <li
              key={s.id}
              className={`step${done.has(s.id) ? ' done' : ''}${current === s.id ? ' current' : ''}`}
            >
              <span className="step-dot" aria-hidden="true">
                {done.has(s.id) ? '✓' : STEPS.findIndex((x) => x.id === s.id) + 1}
              </span>
              <div>
                <h3>
                  {s.title}{' '}
                  {done.has(s.id) ? (
                    <StatusBadge Tone="ok" label="Done" />
                  ) : current === s.id ? (
                    <StatusBadge Tone="info" label="Current" />
                  ) : (
                    <StatusBadge Tone="muted" label="Waiting" />
                  )}
                </h3>
                <p>{s.body}</p>
                <div className="btn-row">
                  <button type="button" className="btn btn-secondary" onClick={() => setCurrent(s.id)}>
                    Open step
                  </button>
                  {!done.has(s.id) && (
                    <button type="button" className="btn btn-secondary" onClick={() => markDone(s.id)}>
                      Mark done
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      {current === 'connect' && (
        <Section title="Step 1 — Connect Telegram">
          <Planned reason="The backend has no Telegram connect endpoint in this build, so setup cannot complete against the server." />
          <p>
            The supported path will be: add the Wizard Ops bot to your group. Wizard Ops never needs your
            personal Telegram password or login code, and a saved bot token is never shown in the browser.
          </p>
          <fieldset disabled aria-label="Telegram setup (planned)">
            <legend>Telegram setup (disabled preview)</legend>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" disabled>
                Continue with Telegram setup
              </button>
              <button type="button" className="btn btn-secondary" disabled>
                Add Wizard Ops bot
              </button>
            </div>
          </fieldset>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={status.reload}>
              Check again (reads live server state)
            </button>
          </div>
        </Section>
      )}

      {current === 'verify' && (
        <Section title="Step 2 — Verify the group and permissions">
          <Planned reason="Group verification and permission checks need a backend endpoint that does not exist yet." />
          <p>
            When implemented, the dashboard will show the verified group name, a limited identifier, and a
            permission checklist (read messages, send messages — requested only when a feature truly needs
            them). Anything unverifiable stays <strong>Setup incomplete</strong>.
          </p>
          <fieldset disabled aria-label="Group verification (planned)">
            <legend>Group verification (disabled preview)</legend>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" disabled>
                Verify permissions
              </button>
              <button type="button" className="btn btn-secondary" disabled>
                This is the correct community
              </button>
            </div>
          </fieldset>
        </Section>
      )}

      {current === 'observe' && (
        <Section title="Step 3 — What should Wizard Ops pay attention to?">
          <p className="muted small">
            Observation starts by default; public auto-replies and punitive actions are never enabled here.
            Choices below are kept in this browser session only — the backend has no settings endpoint yet.
          </p>
          <fieldset>
            <legend>Observed categories (session only)</legend>
            {CATEGORIES.map((c) => (
              <div className="check-row" key={c}>
                <input
                  type="checkbox"
                  id={`obs-${c}`}
                  checked={observed.has(c)}
                  onChange={() => toggleCategory(c)}
                />
                <label htmlFor={`obs-${c}`}>{c}</label>
              </div>
            ))}
          </fieldset>
          <p className="small">
            Selected: <span className="num">{observed.size}</span> of {CATEGORIES.length}
          </p>
        </Section>
      )}

      {current === 'knowledge' && (
        <Section title="Step 4 — Add knowledge">
          <p>
            Project answers must come from team-approved information. Creating entries works now via the
            knowledge API: <a href="#/knowledge">open Knowledge and playbook</a>.
          </p>
          {knowledge.loading && <LoadingState label="Loading knowledge…" />}
          {knowledge.data && (
            <p>
              Approved entries so far: <strong className="num">{approvedCount}</strong>
              {approvedCount === 0 && ' — add the first facts before activating.'}
            </p>
          )}
        </Section>
      )}

      {current === 'behavior' && (
        <Section title="Step 5 — Behavior and boundaries">
          <Planned reason="Behavior, escalation, and automation settings have no backend endpoints in this build." />
          <p>
            Defaults stay conservative until configured: observation or draft mode, automatic FAQ replies off,
            and human approval required for punitive or public actions.{' '}
            <a href="#/settings">Review Settings</a>
          </p>
        </Section>
      )}

      {current === 'activate' && (
        <Section title="Step 6 — Review and activate">
          {status.loading && !st && <LoadingState label="Loading workspace state…" />}
          {st && (
            <dl className="kv">
              <dt>Automation</dt>
              <dd>{st.paused ? 'Paused' : 'Running configured behavior'}</dd>
              <dt>Pending approvals</dt>
              <dd className="num">{st.pendingApprovals}</dd>
              <dt>Approved knowledge</dt>
              <dd className="num">{approvedCount}</dd>
              <dt>Measured usage</dt>
              <dd className="num">${st.usageUsd.toFixed(4)}</dd>
            </dl>
          )}
          <p className="muted small">
            Setup warnings: Telegram verification is Planned (no endpoint), so treat activation as
            draft/observation readiness, not full public activity.
          </p>
        </Section>
      )}

      <Section title="Connection settings">
        <Planned reason="Disconnect and removal need a backend endpoint that does not exist yet. Nothing here changes the integration." />
        <fieldset disabled aria-label="Disconnect (planned)">
          <legend>Disconnect Telegram (disabled preview)</legend>
          <p className="muted small">
            Disconnecting would stop new updates, keep history under the retention policy, and never reveal a
            token.
          </p>
          <button type="button" className="btn btn-danger" disabled>
            Disconnect Telegram
          </button>
        </fieldset>
      </Section>
    </div>
  );
}
