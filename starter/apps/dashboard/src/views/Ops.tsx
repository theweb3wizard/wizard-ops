import { useMemo, useState } from 'react';
import type { ApiClient } from '../api';
import { canViewAudit, useSession } from '../session';
import { useLocal } from '../local';
import {
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  PermDenied,
  Planned,
  Section,
  fmtTime,
  fmtUsd,
  useFetch,
} from '../ui';

export function Reports({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const { corrections } = useLocal();
  const tasks = useFetch(() => client.tasks(), `tasks${key}`);
  const usage = useFetch(() => client.usage(), `usage${key}`);
  const audit = useFetch(() => client.audit(), `audit${key}`);
  const [days, setDays] = useState('30');

  const role = info?.role ?? 'viewer';
  const cutoff = useMemo(() => Date.now() - Number(days) * 24 * 3600 * 1000, [days]);

  const inRange = useMemo(() => {
    const all = tasks.data?.tasks ?? [];
    return all.filter((t) => t.createdAt >= cutoff);
  }, [tasks.data, cutoff]);

  const byState = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of inRange) m.set(t.state, (m.get(t.state) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inRange]);

  const ignoredReasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of inRange.filter((t) => t.state === 'ignored' || t.state === 'failed'))
      m.set(t.errorCode ?? 'no safe answer found', (m.get(t.errorCode ?? 'no safe answer found') ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [inRange]);

  const usageRows = useMemo(
    () => (usage.data?.rows ?? []).filter((r) => r.createdAt >= cutoff),
    [usage.data, cutoff]
  );
  const usageTotal = usageRows.reduce((s, r) => s + r.estimatedCostUsd, 0);
  const auditRows = useMemo(
    () => (audit.data?.entries ?? []).filter((e) => e.createdAt >= cutoff),
    [audit.data, cutoff]
  );

  return (
    <div>
      <div className="page-head">
        <h1>Reports</h1>
        <p>
          Measured activity, escalations, corrections, and usage — computed from live API records in this
          workspace. Figures are facts from the server; interpretations are labelled as such.
        </p>
      </div>

      <Section title="Scope">
        <div className="grid grid-2">
          <Field label="Date range">
            <select value={days} onChange={(e) => setDays(e.target.value)}>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </select>
          </Field>
          <Field
            label="Community"
            hint="Reports are scoped to your workspace by the server. Cross-workspace reporting is not available."
          >
            <select value={info?.tenantId ?? ''} disabled aria-label="Community (only your workspace)">
              <option value={info?.tenantId ?? ''}>{info?.tenantId ?? '—'}</option>
            </select>
          </Field>
        </div>
      </Section>

      <Section title="Activity">
        {tasks.loading && <LoadingState label="Loading activity…" />}
        {tasks.error && <ErrorState error={tasks.error} onRetry={tasks.reload} />}
        {tasks.data && inRange.length === 0 && (
          <EmptyState
            title="No events in range"
            body="Try a wider date range, or check the inbox for live state."
          />
        )}
        {byState.length > 0 && (
          <div className="table-wrap">
            <table className="data">
              <caption>
                Tasks by state —{' '}
                <dfn title="The lifecycle stage of each unit of work, as recorded by the server.">state</dfn>{' '}
                counts
              </caption>
              <thead>
                <tr>
                  <th scope="col">State</th>
                  <th scope="col">Count</th>
                  <th scope="col">Share</th>
                </tr>
              </thead>
              <tbody>
                {byState.map(([s, n]) => (
                  <tr key={s}>
                    <td>{s.replace('_', ' ')}</td>
                    <td className="num">{n}</td>
                    <td className="num">
                      {inRange.length > 0 ? `${Math.round((n / inRange.length) * 100)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Ignored and failed by reason">
        <p className="muted small">
          <dfn title="The machine-readable reason the server recorded for an ignored or failed task.">
            Reason codes
          </dfn>{' '}
          explain why the agent stayed silent or gave up.
        </p>
        {ignoredReasons.length === 0 ? (
          <p className="muted">None in range.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <caption>Silence and failure reasons</caption>
              <thead>
                <tr>
                  <th scope="col">Reason</th>
                  <th scope="col">Count</th>
                </tr>
              </thead>
              <tbody>
                {ignoredReasons.map(([r, n]) => (
                  <tr key={r}>
                    <td>
                      <code>{r}</code>
                    </td>
                    <td className="num">{n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Corrections and audit">
        <p>
          Session corrections recorded: <strong className="num">{corrections.length}</strong>{' '}
          <span className="muted">(browser session only; one correction is not proof of learning).</span>
        </p>
        {!canViewAudit(role) ? (
          <PermDenied
            what="Audit detail needs an owner, admin, or operator."
            need="Your role can read aggregate reports but not the audit trail."
          />
        ) : (
          <>
            {audit.loading && <LoadingState label="Loading audit trail…" />}
            {audit.error && <ErrorState error={audit.error} onRetry={audit.reload} />}
            {audit.data && (
              <p>
                Audit entries in range: <strong className="num">{auditRows.length}</strong>{' '}
                <a href="#/settings">Inspect the trail in Settings</a>
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Usage and cost">
        {usage.loading && <LoadingState label="Loading usage…" />}
        {usage.error && <ErrorState error={usage.error} onRetry={usage.reload} />}
        {usage.data && (
          <p>
            <span className="num">{usageRows.length}</span> model calls in range, estimated{' '}
            <strong className="num">{fmtUsd(usageTotal)}</strong>. Estimates may differ from provider billing.{' '}
            <a href="#/usage">Full breakdown in Usage and plan</a>
          </p>
        )}
      </Section>

      <Section title="Weekly summary">
        <p className="muted">
          Generated summaries must separate measured facts from interpretation — and never invent time saved,
          sentiment, or success rates. Automatic summaries are Planned.
        </p>
        <Planned reason="Summary generation has no backend endpoint in this build." />
        <fieldset disabled aria-label="Weekly summary (planned)">
          <legend>Weekly summary (disabled preview)</legend>
          <button type="button" className="btn btn-secondary" disabled>
            Generate summary
          </button>
        </fieldset>
      </Section>

      <Section title="Export">
        <Planned reason="Exports have no backend endpoint in this build." />
        <fieldset disabled aria-label="Export (planned)">
          <legend>Export (disabled preview)</legend>
          <button type="button" className="btn btn-secondary" disabled>
            Export report
          </button>
        </fieldset>
      </Section>
    </div>
  );
}

export function Usage({ client }: { client: ApiClient }) {
  const { apiBase, token } = useSession();
  const key = `${apiBase}::${token}`;
  const [threshold, setThreshold] = useState('80');
  const usage = useFetch(() => client.usage(), `usage${key}`);
  const status = useFetch(() => client.status(), `status${key}`);

  const rows = useMemo(
    () => [...(usage.data?.rows ?? [])].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    [usage.data]
  );
  const byType = useMemo(() => {
    const m = new Map<string, { calls: number; cost: number }>();
    for (const r of usage.data?.rows ?? []) {
      const cur = m.get(r.callType) ?? { calls: 0, cost: 0 };
      cur.calls += 1;
      cur.cost += r.estimatedCostUsd;
      m.set(r.callType, cur);
    }
    return [...m.entries()];
  }, [usage.data]);

  return (
    <div>
      <div className="page-head">
        <h1>Usage and plan</h1>
        <p>
          Included allowance, measured usage, estimated cost, and limits. The server blocks nonessential model
          calls before spend when a budget is exhausted — never silently.
        </p>
      </div>

      <Section title="Measured usage">
        {usage.loading && <LoadingState label="Loading usage…" />}
        {usage.error && <ErrorState error={usage.error} onRetry={usage.reload} />}
        {usage.data && (
          <>
            <dl className="kv">
              <dt>Model calls</dt>
              <dd className="num">{usage.data.calls}</dd>
              <dt>Estimated cost</dt>
              <dd className="num">{fmtUsd(usage.data.totalUsd)}</dd>
              <dt>Budget state</dt>
              <dd>
                {status.data?.paused ? (
                  <span>
                    Workspace is paused — deterministic safe functions may continue; no consequential action
                    runs because AI is unavailable.
                  </span>
                ) : (
                  <span>Within budget as far as the API reports. Caps are enforced server-side.</span>
                )}
              </dd>
            </dl>
            {byType.length > 0 && (
              <div className="table-wrap">
                <table className="data">
                  <caption>
                    Breakdown by{' '}
                    <dfn title="Why the model was called: classifying an event, drafting a reply, or a bounded fallback after a failure.">
                      call type
                    </dfn>
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Call type</th>
                      <th scope="col">Calls</th>
                      <th scope="col">Estimated cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byType.map(([t, v]) => (
                      <tr key={t}>
                        <td>{t}</td>
                        <td className="num">{v.calls}</td>
                        <td className="num">{fmtUsd(v.cost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="Call detail">
        {rows.length === 0 ? (
          <p className="muted">No model calls recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <caption>Most recent calls (up to 100)</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Type</th>
                  <th scope="col">Model</th>
                  <th scope="col">Tokens in/out</th>
                  <th scope="col">Est. cost</th>
                  <th scope="col">Latency</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{fmtTime(r.createdAt)}</td>
                    <td>{r.callType}</td>
                    <td className="mono small">
                      {r.provider}/{r.model}
                    </td>
                    <td className="num">
                      {r.inputTokens}/{r.outputTokens}
                    </td>
                    <td className="num">{fmtUsd(r.estimatedCostUsd)}</td>
                    <td className="num">{r.latencyMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Plan and limits">
        <Planned reason="Plan, allowance, and billing endpoints do not exist in this build. The API reports measured usage only." />
        <fieldset disabled aria-label="Usage threshold (planned)">
          <legend>Warning threshold (disabled preview)</legend>
          <label className="field-label" htmlFor="threshold">
            Warn me at
          </label>
          <select id="threshold" value={threshold} onChange={(e) => setThreshold(e.target.value)} disabled>
            <option value="50">50% of allowance</option>
            <option value="80">80% of allowance</option>
            <option value="100">100% of allowance</option>
          </select>
        </fieldset>
        <fieldset disabled aria-label="Subscription (planned)">
          <legend>Subscription (disabled preview)</legend>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" disabled>
              Choose plan / Upgrade
            </button>
            <button type="button" className="btn btn-secondary" disabled>
              View invoices
            </button>
          </div>
        </fieldset>
        <p className="muted small">
          If a payment integration lands later, checkout will verify payment-provider webhooks on the server —
          never trust a browser success redirect alone.
        </p>
      </Section>
    </div>
  );
}
