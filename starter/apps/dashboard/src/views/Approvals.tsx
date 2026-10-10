import { useMemo, useState } from 'react';
import { ApiError, type ApiClient } from '../api';
import { canApproveAction, canDecideAnyApproval, useSession } from '../session';
import type { ApprovalRecord, Role } from '../types';
import {
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  LoadingState,
  Notice,
  PermDenied,
  Section,
  StatusBadge,
  fmtTime,
  useFetch,
} from '../ui';

export default function Approvals({ client }: { client: ApiClient }) {
  const { apiBase, token, info } = useSession();
  const key = `${apiBase}::${token}`;
  const approvals = useFetch(() => client.approvals(), `approvals${key}`);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const role = info?.role ?? 'viewer';
  const list = useMemo(
    () => [...(approvals.data?.approvals ?? [])].sort((a, b) => a.expiresAt - b.expiresAt),
    [approvals.data]
  );
  const selected = list.find((a) => a.id === selectedId) ?? null;

  if (!canDecideAnyApproval(role)) {
    return (
      <div>
        <div className="page-head">
          <h1>Approvals</h1>
          <p>Actions awaiting human decisions.</p>
        </div>
        <PermDenied
          what="Reviewing approvals needs an owner, admin, operator, or moderator."
          need="Viewers can read reports but cannot approve actions."
        />
      </div>
    );
  }

  return (
    <div>
      <div className="page-head">
        <h1>Approvals</h1>
        <p>
          Each approval binds one exact action, target, arguments, workspace, and expiry. A stale page cannot
          revive a decided or expired approval — the server revalidates everything.
        </p>
      </div>

      <Notice message={notice} />

      {approvals.loading && <LoadingState label="Loading approvals…" />}
      {approvals.error && <ErrorState error={approvals.error} onRetry={approvals.reload} />}
      {approvals.data && list.length === 0 && (
        <EmptyState
          title="No pending approvals"
          body="New consequential actions needing a decision will appear here."
          action={
            <button type="button" className="btn btn-secondary" onClick={approvals.reload}>
              Reload
            </button>
          }
        />
      )}
      {list.length > 0 && (
        <>
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSelectedId(null);
                approvals.reload();
              }}
            >
              Reload list
            </button>
          </div>
          <ul className="card-list">
            {list.map((a) => (
              <ApprovalCard
                key={a.id}
                approval={a}
                role={role}
                selected={a.id === selectedId}
                onOpen={() => setSelectedId(a.id)}
              />
            ))}
          </ul>
        </>
      )}

      {selected && (
        <ApprovalDetail
          client={client}
          approval={selected}
          role={role}
          onClose={() => setSelectedId(null)}
          onDecided={(msg) => {
            setNotice(msg);
            setSelectedId(null);
            approvals.reload();
          }}
        />
      )}
    </div>
  );
}

function ApprovalCard({
  approval: a,
  role,
  selected,
  onOpen,
}: {
  approval: ApprovalRecord;
  role: Role;
  selected: boolean;
  onOpen: () => void;
}) {
  const expired = a.expiresAt <= Date.now();
  const allowed = canApproveAction(role, a.action);
  return (
    <li className="card">
      <h3>
        <code>{a.action}</code>
      </h3>
      <div className="meta-row">
        {expired ? (
          <StatusBadge Tone="bad" label="Expired" />
        ) : (
          <StatusBadge Tone="warn" label={`Expires ${fmtTime(a.expiresAt)}`} />
        )}
        {!allowed && <StatusBadge Tone="muted" label="Not permitted for your role" />}
        <span>
          Task <code>{a.taskId.slice(0, 8)}</code>
        </span>
        <span>Policy {a.policyVersion}</span>
      </div>
      <div className="card-actions">
        <button type="button" className="btn btn-secondary" onClick={onOpen}>
          {selected ? 'Close detail' : 'Open detail'}
        </button>
      </div>
    </li>
  );
}

function ApprovalDetail({
  client,
  approval,
  role,
  onClose,
  onDecided,
}: {
  client: ApiClient;
  approval: ApprovalRecord;
  role: Role;
  onClose: () => void;
  onDecided: (msg: string) => void;
}) {
  const [step, setStep] = useState<'review' | 'confirm-approve' | 'confirm-reject'>('review');
  const [echo, setEcho] = useState<{ action: string; args: unknown; expiresAt: number } | null>(null);
  const [rejectReason, setRejectReason] = useState('context_misunderstood');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [ack, setAck] = useState(false);
  const [ackError, setAckError] = useState<string | null>(null);

  const allowed = canApproveAction(role, approval.action);
  const expired = approval.expiresAt <= Date.now();

  async function startApprove() {
    setWorking(true);
    setError(null);
    try {
      const res = await client.approveEcho(approval.id);
      if (!res.requiresConfirmation) {
        onDecided('No confirmation needed — reloading current state.');
        return;
      }
      setEcho({
        action: res.action ?? approval.action,
        args: res.proposedArgs ?? approval.proposedArgs,
        expiresAt: res.expiresAt ?? approval.expiresAt,
      });
      setStep('confirm-approve');
    } catch (e) {
      if (e instanceof ApiError && (e.code === 'not_found' || e.code === 'approval_not_found')) {
        onDecided('That approval is no longer pending — the list has been reloaded.');
        return;
      }
      setError(e);
    } finally {
      setWorking(false);
    }
  }

  async function confirmApprove() {
    if (!ack) {
      setAckError('Confirm you reviewed the exact action and arguments first.');
      return;
    }
    setWorking(true);
    setError(null);
    try {
      await client.approveConfirm(approval.id);
      onDecided(
        `Approved ${approval.action}. The server revalidated role, expiry, and arguments before recording.`
      );
    } catch (e) {
      setError(e);
      setStep('review');
    } finally {
      setWorking(false);
    }
  }

  async function confirmReject() {
    setWorking(true);
    setError(null);
    try {
      await client.reject(approval.id);
      onDecided(
        `Rejected (${rejectReason.replace('_', ' ')}). Nothing was executed. The reason is your local note; the server records the rejection with your identity and role.`
      );
    } catch (e) {
      setError(e);
      setStep('review');
    } finally {
      setWorking(false);
    }
  }

  return (
    <Section title={`Review ${approval.action}`}>
      {error ? <ErrorState error={error} /> : null}
      <dl className="kv">
        <dt>Action</dt>
        <dd>
          <code>{approval.action}</code>
        </dd>
        <dt>Exact arguments</dt>
        <dd>
          <pre>{JSON.stringify(approval.proposedArgs, null, 2)}</pre>
        </dd>
        <dt>Workspace</dt>
        <dd className="mono">{approval.tenantId}</dd>
        <dt>Task</dt>
        <dd className="mono">{approval.taskId}</dd>
        <dt>Expires</dt>
        <dd>
          {fmtTime(approval.expiresAt)}{' '}
          {expired ? (
            <StatusBadge Tone="bad" label="Expired — cannot execute" />
          ) : (
            <StatusBadge Tone="warn" label="Pending" />
          )}
        </dd>
        <dt>Policy</dt>
        <dd className="mono">{approval.policyVersion}</dd>
      </dl>

      {!allowed && (
        <PermDenied
          what={`Your role cannot approve ${approval.action}.`}
          need="Moderators may approve message deletion and member mutes; operators may approve playbook and announcement publishing; owners and admins may approve anything."
        />
      )}
      {expired && (
        <div className="alert alert-error" role="alert">
          <p className="alert-title">Expired</p>
          <p>
            This approval can no longer execute. If action is still appropriate, handle it as a fresh task.
          </p>
        </div>
      )}

      {allowed && !expired && step === 'review' && (
        <div className="btn-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={working}
            onClick={() => void startApprove()}
          >
            {working ? 'Checking…' : 'Approve action'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={working}
            onClick={() => setStep('confirm-reject')}
          >
            Reject
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      )}

      {step === 'confirm-approve' && echo && (
        <ConfirmDialog
          title={`Approve ${echo.action}?`}
          body={
            <>
              <p>You are approving exactly this action with exactly these arguments:</p>
              <pre>{JSON.stringify(echo.args, null, 2)}</pre>
              <p className="small">
                Expires: {fmtTime(echo.expiresAt)}. Only the approved arguments may execute.
              </p>
              <div className="check-row">
                <input
                  type="checkbox"
                  id="approve-ack"
                  checked={ack}
                  onChange={(e) => {
                    setAck(e.target.checked);
                    setAckError(null);
                  }}
                />
                <label htmlFor="approve-ack">I reviewed the exact action, target, and arguments.</label>
              </div>
              {ackError && (
                <p className="field-error" role="alert">
                  {ackError}
                </p>
              )}
            </>
          }
          confirmLabel={working ? 'Approving…' : 'Confirm approval'}
          onConfirm={() => void confirmApprove()}
          onCancel={() => {
            setStep('review');
            setEcho(null);
            setAck(false);
          }}
        />
      )}

      {step === 'confirm-reject' && (
        <ConfirmDialog
          title="Reject this approval?"
          body={
            <>
              <p>Nothing will execute. Feedback stays scoped to this workspace and rule.</p>
              <Field
                label="Reason"
                hint="Your local note for the team. The server records the rejection with your identity and role."
              >
                <select value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}>
                  <option value="context_misunderstood">Context misunderstood</option>
                  <option value="rule_not_applicable">Rule not applicable</option>
                  <option value="harmless_discussion">Harmless discussion</option>
                  <option value="insufficient_evidence">Insufficient evidence</option>
                </select>
              </Field>
            </>
          }
          confirmLabel={working ? 'Rejecting…' : 'Confirm rejection'}
          danger
          onConfirm={() => void confirmReject()}
          onCancel={() => setStep('review')}
        />
      )}

      {step === 'review' && (expired || !allowed) && (
        <div className="btn-row">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      )}
    </Section>
  );
}
