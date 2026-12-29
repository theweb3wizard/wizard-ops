import { useEffect, useState, type FormEvent } from 'react';
import type { ApiClient } from './api';
import { useSession } from './session';
import { Field, Planned, StatusBadge, deriveMode, useFetch } from './ui';
import Home from './views/Home';
import { Icon, BrandMark } from './icons';
import Connect from './views/Connect';
import Inbox from './views/Inbox';
import Approvals from './views/Approvals';
import Knowledge from './views/Knowledge';
import Assurance from './views/Assurance';
import { Reports, Usage } from './views/Ops';
import { Help, Settings, Team } from './views/Admin';

type Route =
  | 'home'
  | 'communities'
  | 'inbox'
  | 'approvals'
  | 'assurance'
  | 'knowledge'
  | 'reports'
  | 'settings'
  | 'usage'
  | 'team'
  | 'help';

const NAV: Array<{ id: Route; label: string; group?: string }> = [
  { id: 'home', label: 'Home', group: 'Workspace' },
  { id: 'assurance', label: 'Official answer registry' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'inbox', label: 'Inbox and activity' },
  { id: 'knowledge', label: 'Knowledge and playbook' },
  { id: 'communities', label: 'Communities', group: 'Operations' },
  { id: 'reports', label: 'Reports' },
  { id: 'usage', label: 'Usage and plan' },
  { id: 'settings', label: 'Settings', group: 'Administration' },
  { id: 'team', label: 'Team' },
  { id: 'help', label: 'Help' },
];

function parseRoute(): Route {
  const h = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return (NAV.some((n) => n.id === h) ? h : 'home') as Route;
}

export default function App() {
  const { info, client } = useSession();
  const [route, setRoute] = useState<Route>(parseRoute);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute());
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (!info || !client) return <SignIn />;

  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to main content
      </a>
      <Sidebar route={route} setRoute={setRoute} client={client} />
      <div className="main-col">
        <ModeStrip client={client} route={route} />
        <main id="main" tabIndex={-1} className="content">
          {route === 'home' && <Home client={client} />}
          {route === 'communities' && <Connect client={client} />}
          {route === 'inbox' && <Inbox client={client} />}
          {route === 'approvals' && <Approvals client={client} />}
          {route === 'assurance' && <Assurance client={client} />}
          {route === 'knowledge' && <Knowledge client={client} />}
          {route === 'reports' && <Reports client={client} />}
          {route === 'settings' && <Settings client={client} />}
          {route === 'usage' && <Usage client={client} />}
          {route === 'team' && <Team />}
          {route === 'help' && <Help />}
        </main>
      </div>
    </div>
  );
}

function Sidebar({
  route,
  setRoute,
  client,
}: {
  route: Route;
  setRoute: (r: Route) => void;
  client: ApiClient;
}) {
  const { info, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const status = useFetch(() => client.status(), 'nav-status');

  function go(id: Route) {
    setRoute(id);
    setOpen(false);
    if (window.location.hash !== `#/${id}`) window.location.hash = `#/${id}`;
    else window.scrollTo(0, 0);
  }

  return (
    <header className="sidebar">
      <div className="brand-row">
        <BrandMark />
        <div>
          <p className="brand-name">Wizard Ops</p>
          <p className="brand-sub">SUPPORT ASSURANCE</p>
        </div>
        <button
          type="button"
          className="menu-toggle"
          aria-expanded={open}
          aria-controls="primary-nav"
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name={open ? 'close' : 'menu'} /> {open ? 'Close menu' : 'Menu'}
        </button>
      </div>
      <nav
        aria-label="Primary"
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            setOpen(false);
            document.querySelector<HTMLButtonElement>('.menu-toggle')?.focus();
          }
        }}
      >
        <ul id="primary-nav" className={`nav-list${open ? ' open' : ''}`}>
          {NAV.map((n) => (
            <li key={n.id}>
              {n.group && <p className="nav-group">{n.group}</p>}
              <a
                href={`#/${n.id}`}
                className="nav-link"
                aria-current={route === n.id ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  go(n.id);
                }}
              >
                <Icon name={n.id} />
                {n.label}
                {n.id === 'approvals' && (status.data?.pendingApprovals ?? 0) > 0 && (
                  <span className="nav-count" aria-label={`${status.data?.pendingApprovals} pending`}>
                    {status.data?.pendingApprovals}
                  </span>
                )}
              </a>
            </li>
          ))}
          <li className="nav-account">
            <span className="account-avatar" aria-hidden="true">
              {info?.userId.slice(0, 1).toUpperCase()}
            </span>
            <div className="account-text">
              <strong>{info?.userId}</strong>
              <span>
                {info?.tenantId} · {info?.role}
              </span>
            </div>
            <button
              type="button"
              className="signout-button"
              aria-label={`Sign out (${info?.userId})`}
              title="Sign out"
              onClick={signOut}
            >
              <Icon name="signout" />
            </button>
          </li>
        </ul>
      </nav>
    </header>
  );
}

function ModeStrip({ client, route }: { client: ApiClient; route: Route }) {
  const { info } = useSession();
  const status = useFetch(() => client.status(), 'modestrip');
  const st = status.data;
  const mode = st ? deriveMode(st) : null;

  return (
    <div
      className={`mode-strip${st?.paused ? ' is-paused' : ''}${st?.globalKilled ? ' is-killed' : ''}`}
      role="status"
      aria-label="Workspace mode"
    >
      <span className="current-route">
        <Icon name={route} /> {NAV.find((n) => n.id === route)?.label}
      </span>
      {status.loading && !st && <span>Checking workspace state…</span>}
      {st && mode && (
        <>
          <StatusBadge Tone={mode.Tone} label={mode.label} />
          {st.globalKilled && <StatusBadge Tone="bad" label="Platform hold" />}
          <span className="who">
            {info?.tenantId} · {info?.role} · {st.pendingApprovals} pending approval
            {st.pendingApprovals === 1 ? '' : 's'}
          </span>
        </>
      )}
      {status.error && !st && <span>Workspace state unavailable — open Home to retry.</span>}
    </div>
  );
}

function SignIn() {
  const { apiBase, setApiBase, signIn, signInManaged } = useSession();
  const managedLogin = import.meta.env.VITE_MANAGED_LOGIN === 'true';
  const [managedError, setManagedError] = useState('');
  const [checking, setChecking] = useState(false);
  const [base, setBase] = useState(apiBase);
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const t = token.trim();
    if (!t) {
      setTokenError('Enter a development token — nothing was submitted.');
      return;
    }
    if (!t.startsWith('dev-') || t.split('-').length < 4) {
      setTokenError(
        'That token shape is wrong. Use dev-<workspace>-<role>-<name>, for example dev-acme-owner-sam.'
      );
      return;
    }
    setTokenError(null);
    setApiBase(base.trim());
    if (!signIn(t)) setTokenError('That token was not accepted. Check the workspace, role, and name.');
  }

  return (
    <div className="signin-wrap">
      <div className="signin-card">
        <BrandMark />
        <p className="signin-kicker">WIZARD OPS / SUPPORT ASSURANCE</p>
        <h1>Enter your workspace</h1>
        <p className="muted">
          Approve your official answers. Review upcoming changes. See which questions would be held. Local
          demo uses a development token — held in session memory only, never stored.
        </p>
        {managedLogin ? (
          <div>
            <p>
              Sign in through the deployment’s protected Cloudflare Access session. No development credentials
              are accepted.
            </p>
            <button
              className="btn btn-primary"
              type="button"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                setManagedError('');
                if (!(await signInManaged()))
                  setManagedError(
                    'Session unavailable. Confirm Access is configured for this deployment and your administrator has assigned your workspace.'
                  );
                setChecking(false);
              }}
            >
              {checking ? 'Checking…' : 'Continue with Access'}
            </button>
            {managedError && <p role="alert">{managedError}</p>}
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <Field
              label="API base URL"
              hint="Same origin by default (uses the dev proxy). Set the worker URL when hosting separately."
            >
              <input
                type="text"
                value={base}
                onChange={(e) => setBase(e.target.value)}
                placeholder="(same origin)"
                inputMode="url"
                autoComplete="off"
              />
            </Field>
            <Field
              label="Development token"
              hint="Shape: dev-<workspace>-<role>-<name>. Roles: owner, admin, operator, moderator, viewer."
              error={tokenError}
            >
              <input
                type={show ? 'text' : 'password'}
                value={token}
                onChange={(e) => {
                  setToken(e.target.value);
                  setTokenError(null);
                }}
                placeholder="dev-acme-owner-sam"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <div className="check-row">
              <input
                type="checkbox"
                id="show-token"
                checked={show}
                onChange={(e) => setShow(e.target.checked)}
              />
              <label htmlFor="show-token">Show token while typing</label>
            </div>
            <div className="btn-row">
              <button type="submit" className="btn btn-primary">
                Sign in
              </button>
            </div>
          </form>
        )}
        <Planned
          label="Planned"
          reason="Managed Access requires deployment-side configuration. Workspace creation and billing checkout are not self-service."
        />
        <details className="helpbox">
          <summary>Why is sign-in a token field?</summary>
          <p>
            This build uses a development-only credential stub. Production sign-in must use a managed provider
            — the stub refuses to run outside development.
          </p>
        </details>
      </div>
    </div>
  );
}
