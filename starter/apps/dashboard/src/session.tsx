import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { createClient, type ApiClient } from './api';
import type { ActionType, Role } from './types';

export interface SessionInfo {
  tenantId: string;
  role: Role;
  userId: string;
}

const VALID_ROLES: Role[] = ['owner', 'admin', 'operator', 'moderator', 'viewer'];

/** Parse dev-<tenant>-<role>-<user>. Client-side display only; the server re-verifies. */
export function parseDevToken(token: string): SessionInfo | null {
  const t = token.trim();
  if (!t.startsWith('dev-')) return null;
  const parts = t.split('-');
  if (parts.length < 4) return null;
  const [, tenantId, role, ...rest] = parts;
  if (!tenantId || !VALID_ROLES.includes(role as Role)) return null;
  return { tenantId, role: role as Role, userId: rest.join('-') || 'dev-user' };
}

/** Mirrors backend packages/policy/src/roles.ts for usability gating only. */
export function canApproveAction(role: Role, action: ActionType): boolean {
  if (role === 'owner' || role === 'admin') return true;
  if (role === 'operator') return action === 'publish_playbook_change' || action === 'publish_announcement';
  if (role === 'moderator') return action === 'delete_message' || action === 'mute_member';
  return false;
}

export const canDecideAnyApproval = (r: Role) => r !== 'viewer';
export const canCreateKnowledge = (r: Role) => r === 'owner' || r === 'admin' || r === 'operator';
export const canApproveKnowledge = (r: Role) => r === 'owner' || r === 'admin';
export const canPause = (r: Role) => r === 'owner' || r === 'admin';
export const canViewAudit = (r: Role) => r === 'owner' || r === 'admin' || r === 'operator';

interface SessionCtx {
  apiBase: string;
  setApiBase: (b: string) => void;
  token: string | null;
  info: SessionInfo | null;
  client: ApiClient | null;
  signIn: (token: string) => boolean;
  signInManaged: () => Promise<boolean>;
  signOut: () => void;
}

const Ctx = createContext<SessionCtx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  // Token lives in React state (session memory) only — never localStorage.
  // Default API base comes from the build (Vercel) or stays blank for same-origin dev.
  const [apiBase, setApiBase] = useState(
    typeof import.meta !== 'undefined' && (import.meta.env?.VITE_API_BASE_URL as string | undefined)
      ? (import.meta.env.VITE_API_BASE_URL as string)
      : ''
  );
  const [token, setToken] = useState<string | null>(null);
  const [managed, setManaged] = useState<SessionInfo | null>(null);

  const value = useMemo<SessionCtx>(() => {
    const info = managed ?? (token ? parseDevToken(token) : null);
    return {
      apiBase,
      setApiBase,
      token: info ? token : null,
      info,
      client: managed ? createClient('', '') : info && token ? createClient(apiBase, token) : null,
      signIn: (t: string) => {
        if (!parseDevToken(t)) return false;
        setManaged(null);
        setToken(t.trim());
        return true;
      },
      signInManaged: async () => {
        try {
          const s = await createClient('', '').status();
          if (!VALID_ROLES.includes(s.role) || !s.userId) return false;
          setApiBase('');
          setToken(null);
          setManaged({ userId: s.userId, tenantId: s.tenantId, role: s.role });
          return true;
        } catch {
          return false;
        }
      },
      signOut: () => {
        if (managed) window.location.assign('/cdn-cgi/access/logout');
        else setToken(null);
      },
    };
  }, [apiBase, token, managed]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSession outside provider');
  return ctx;
}
