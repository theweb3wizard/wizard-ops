import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, explainError } from './api';
import type { StatusResp } from './types';

/* ---------- data fetching ---------- */

export interface FetchState<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  reload: () => void;
}

export function useFetch<T>(fetcher: () => Promise<T>, depsKey: string): FetchState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetcher()
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e : new Error(String(e)));
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [depsKey, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { data, error, loading, reload };
}

/* ---------- formatting ---------- */

export function fmtTime(ts: number | null | undefined): string {
  if (ts === null || ts === undefined) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

export function fmtUsd(n: number): string {
  return `$${n.toFixed(4)}`;
}

/** Derived operating mode. Backend tracks pause/kill; named modes are display aids. */
export function deriveMode(status: StatusResp): { label: string; Tone: 'ok' | 'warn' | 'bad' | 'muted' } {
  if (status.globalKilled) return { label: 'Platform incident hold', Tone: 'bad' };
  if (status.paused) return { label: 'Paused', Tone: 'warn' };
  return { label: 'Drafting and observing (default)', Tone: 'ok' };
}

/* ---------- primitives ---------- */

export function LoadingState({ label }: { label: string }) {
  return (
    <p className="state-line" role="status">
      <span className="spinner" aria-hidden="true" /> {label}
    </p>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="state-card">
      <p className="state-title">{title}</p>
      {body && <p className="muted">{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const g = explainError(error);
  const code = error instanceof ApiError ? error.code : null;
  return (
    <div className="alert alert-error" role="alert">
      <p className="alert-title">{g.title}</p>
      <p>{g.happened}</p>
      <p>{g.next}</p>
      {code && (
        <p className="muted">
          Technical reference: <code>{code}</code>
        </p>
      )}
      {onRetry && (
        <p>
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            Retry
          </button>
        </p>
      )}
    </div>
  );
}

export function PermDenied({ what, need }: { what: string; need: string }) {
  return (
    <div className="alert alert-warn" role="note" aria-label="Permission denied">
      <p className="alert-title">Not available for your role</p>
      <p>
        {what} — {need}
      </p>
      <p className="muted">
        Permissions are enforced by the server. To request access, ask a workspace owner or visit Help.
      </p>
    </div>
  );
}

/** Status shown as icon + text, never color alone. */
export function StatusBadge({
  Tone,
  label,
}: {
  Tone: 'ok' | 'warn' | 'bad' | 'muted' | 'info';
  label: string;
}) {
  const icon =
    Tone === 'ok' ? '●' : Tone === 'warn' ? '▲' : Tone === 'bad' ? '■' : Tone === 'info' ? '◆' : '○';
  return (
    <span className={`badge badge-${Tone}`}>
      <span aria-hidden="true">{icon}</span> {label}
    </span>
  );
}

/** Marks capability the backend does not expose yet. Renders children disabled. */
export function Planned({ label = 'Planned', reason }: { label?: string; reason: string }) {
  return (
    <p className="planned-note">
      <span className="badge badge-muted">{label} — not yet available</span>{' '}
      <span className="muted">{reason}</span>
    </p>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errId = `${id}-err`;
  const describedBy = `${hint ? hintId : ''} ${error ? errId : ''}`.trim() || undefined;
  const control = isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(
    children
  )
    ? cloneElement(children, {
        id,
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
      })
    : children;
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {hint && (
        <p className="field-hint" id={hintId}>
          {hint}
        </p>
      )}
      {control}
      {error && (
        <p className="field-error" id={errId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Section({
  title,
  intro,
  children,
  labelledBy,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
  labelledBy?: string;
}) {
  const id = useId();
  const headingId = labelledBy ?? id;
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 className="panel-title" id={headingId}>
        {title}
      </h2>
      {intro && <p className="muted">{intro}</p>}
      {children}
    </section>
  );
}

/* ---------- accessible confirm dialog ---------- */

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    opener.current = document.activeElement;
    dialogRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [onCancel]);

  return (
    <div className="dialog-overlay" onClick={onCancel}>
      <div
        ref={dialogRef}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="dialog-title">{title}</h2>
        <div className="dialog-body">{body}</div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- live announcement ---------- */

export function Notice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="notice" role="status" aria-live="polite">
      {message}
    </p>
  );
}
