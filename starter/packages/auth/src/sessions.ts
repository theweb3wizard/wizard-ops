import type { Role } from '../../policy/src/roles.js';

export interface Session {
  userId: string;
  tenantId: string;
  role: Role;
  provider: string;
}

export interface SessionProvider {
  verify(token: string | null): Promise<Session | null>;
}

/**
 * Local-dev stub ONLY. Accepts tokens shaped `dev-<tenantId>-<role>-<userId>`.
 * Refuses to operate outside development (fail closed) so staging/production
 * cannot run without a managed provider (Auth0/Clerk/Cloudflare Access...).
 */
export class DevStubSessions implements SessionProvider {
  constructor(private appEnv: string) {}
  async verify(token: string | null): Promise<Session | null> {
    if (this.appEnv !== 'development') return null;
    if (!token || !token.startsWith('dev-')) return null;
    const parts = token.split('-');
    if (parts.length < 4) return null;
    const [, tenantId, role, ...rest] = parts;
    const valid: Role[] = ['owner', 'admin', 'operator', 'moderator', 'viewer'];
    if (!valid.includes(role as Role)) return null;
    return { userId: rest.join('-') || 'dev-user', tenantId, role: role as Role, provider: 'dev-stub' };
  }
}
