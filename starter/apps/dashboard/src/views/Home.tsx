import { useState } from 'react';
import type { ApiClient } from '../api';
import { canPause, useSession } from '../session';
import { useLocal } from '../local';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PermDenied,
  Section,
  StatusBadge,
  deriveMode,
  fmtTime,
  fmtUsd,
  useFetch,
} from '../ui';

export default function Home({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const { corrections, issues } = useLocal();
  const [confirming, setConfirming] = useState<'pause' | 'resume' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pauseError, setPauseError] = useState<unknown>(null);
  const [acting, setActing] = useState(false);

  const status = useFetch(() => client.status(), `status${key}`);
  const tasks = useFetch(() => client.tasks(), `tasks${key}`);
  const usage = useFetch(() => client.usage(), `usage${key}`);

  const role = info?.role ?? 'viewer';
  const mayPause = canPause(role);

  async function doPauseToggle() {
    if (!status.data) return;
    setActing(true);
    setNotice(null);
    setPauseError(null);
    try {
      if (status.data.paused) {
        await client.resume();
        setNotice('Automation resumed. The workspace returns to its configured behavior only.');
      } else {
        await client.pause();
        setNotice('Automation paused. New side effects stop immediately; history stays visible.');
      }
      setConfirming(null);
      status.reload();
    } catch (e) {
      setPauseError(e);
      setConfirming(null);
    } finally {
      setActing(false);
    }
  }

  if (status.loading && !status.data) return <LoadingState label="Loading workspace status…" />;
  if (status.error && !status.data)
    return (
      <div>
        <h1>Home</h1>
        <ErrorState error={status.error} onRetry={status.reload} />
      </div>
    );

  const st = status.data;
  if (!st)
    return (
      <EmptyState
        title="No status available"
        body="Reload to try again."
        action={
          <button type="button" className="btn btn-secondary" onClick={status.reload}>
            Reload
          </button>
        }
      />
    );

  const mode = deriveMode(st);
  const failed = (tasks.data?.tasks ?? []).filter((t) => t.state === 'failed');
  const recent = [...(tasks.data?.tasks ?? [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  const attention: Array<{ label: string; href: string; detail: string }> = [];
  if (st.globalKilled)
    attention.push({
      label: 'Platform incident hold is active',
      href: '#/settings',
      detail: 'Side effects are blocked platform-wide. See Settings.',
    });
  if (st.pendingApprovals > 0)
    attention.push({
      label: `${st.pendingApprovals} approval${st.pendingApprovals === 1 ? '' : 's'} waiting`,
      href: '#/approvals',
      detail: 'Consequential actions need a human decision.',
    });
  if (failed.length > 0)
    attention.push({
      label: `${failed.length} failed task${failed.length === 1 ? '' : 's'}`,
      href: '#/inbox',
      detail: 'Review failures in the inbox before retrying anything.',
    });
  if (st.paused)
    attention.push({
      label: 'Automation is paused',
      href: '#/communities',
      detail: 'Resume only when behavior and settings look right.',
    });

  return (
    <div>
      <div className="page-head">
        <h1>Home</h1>
        <p>
          Is the community connected, what mode is active, what needs attention, what happened recently, and
          what usage looks like.
        </p>
      </div>

      <Notice message={notice} />
      {pauseError ? <ErrorState error={pauseError} /> : null}

      <Section title="Status">
        <dl className="kv">
          <dt>Workspace</dt>
          <dd className="mono">{st.tenantId}</dd>
          <dt>Mode</dt>
          <dd>
            <StatusBadge Tone={mode.Tone} label={mode.label} />{' '}
            <span className="small muted">
              Named modes are a display aid; the backend tracks pause state.
            </span>
          </dd>
          <dt>Integration</dt>
          <dd>
            {st.globalKilled ? (
              <StatusBadge Tone="bad" label="Hold — side effects blocked" />
            ) : st.paused ? (
              <StatusBadge Tone="warn" label="Paused — no new side effects" />
            ) : (
              <StatusBadge Tone="ok" label="Listening" />
            )}
          </dd>
          <dt>Pending approvals</dt>
          <dd className="num">{st.pendingApprovals}</dd>
          <dt>Measured usage</dt>
          <dd className="num">{fmtUsd(st.usageUsd)}</dd>
        </dl>
        <div className="btn-row">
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
        {confirming && (
          <ConfirmDialog
            title={confirming === 'pause' ? 'Pause automation?' : 'Resume allowed behavior?'}
            body={
              confirming === 'pause' ? (
                <p>
                  Pausing blocks new side effects immediately. In-flight tasks re-check pause before sending
                  or executing. History and settings stay visible.
                </p>
              ) : (
                <p>
                  Resuming returns only to the configured behavior — never to unrestricted operation. Confirm
                  health, permissions, and budget look right first.
                </p>
              )
            }
            confirmLabel={confirming === 'pause' ? 'Pause now' : 'Resume now'}
            danger={confirming === 'pause'}
            onConfirm={() => void doPauseToggle()}
            onCancel={() => setConfirming(null)}
          />
        )}
      </Section>

      <Section title="Needs your attention">
        {attention.length === 0 ? (
          <EmptyState
            title="Nothing waiting"
            body="No pending approvals, failures, or holds on this workspace."
          />
        ) : (
          <ul className="card-list">
            {attention.map((a) => (
              <li key={a.label} className="card">
                <h3>{a.label}</h3>
                <p className="muted small">{a.detail}</p>
                <div className="card-actions">
                  <a className="btn btn-secondary" href={a.href}>
                    Open
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent activity">
        {tasks.loading && <LoadingState label="Loading activity…" />}
        {tasks.error && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
        {tasks.data && recent.length === 0 && (
          <EmptyState title="No activity yet" body="New Telegram events will appear here as tasks." />
        )}
        {tasks.data && recent.length > 0 && (
          <ul className="card-list">
            {recent.map((t) => (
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
                  <a className="btn btn-secondary" href="#/inbox">
                    Open in inbox
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Usage snapshot">
        {usage.loading && <LoadingState label="Loading usage…" />}
        {usage.error && <ErrorState error={usage.error} onRetry={usage.reload} />}
        {usage.data && (
          <p>
            <span className="num">{usage.data.calls}</span> model calls measured this period, estimated{' '}
            <strong className="num">{fmtUsd(usage.data.totalUsd)}</strong>. Estimates may differ from provider
            billing. <a href="#/usage">Open Usage and plan</a>
          </p>
        )}
      </Section>

      {(corrections.length > 0 || issues.length > 0) && (
        <Section title="Your session notes">
          <p className="muted small">Kept in this browser session only — not sent to the backend.</p>
          <p className="small">
            Corrections recorded: <span className="num">{corrections.length}</span> · Issue reports:{' '}
            <span className="num">{issues.length}</span> <a href="#/inbox">Review in inbox</a>
          </p>
        </Section>
      )}
    </div>
  );
}

export function TaskStateBadge({ state }: { state: string }) {
  const Tone =
    state === 'completed'
      ? 'ok'
      : state === 'failed'
        ? 'bad'
        : state === 'needs_approval' || state === 'retry_wait'
          ? 'warn'
          : state === 'ignored' || state === 'rejected'
            ? 'muted'
            : 'info';
  return (
    <StatusBadge Tone={Tone as 'ok' | 'warn' | 'bad' | 'muted' | 'info'} label={state.replace('_', ' ')} />
  );
}
