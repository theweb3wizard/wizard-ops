import type { Role } from '../../policy/src/roles.js';
import type { Session, SessionProvider } from './sessions.js';

const roles = new Set<Role>(['owner', 'admin', 'operator', 'moderator', 'viewer']);
interface AccessBinding {
  subject: string;
  userId: string;
  tenantId: string;
  role: Role;
}
function decode(value: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('invalid_jwt');
  return Uint8Array.from(
    atob(
      value
        .replace(/-/g, '+')
        .replace(/_/g, '/')
        .padEnd(Math.ceil(value.length / 4) * 4, '=')
    ),
    (c) => c.charCodeAt(0)
  );
}
function object(value: string): Record<string, unknown> {
  const decoded: unknown = JSON.parse(new TextDecoder().decode(decode(value)));
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) throw new Error('invalid_jwt');
  return decoded as Record<string, unknown>;
}

/** Accept only Cloudflare Access-signed JWTs from a pinned issuer, audience
 * and deployment-managed subject/tenant role mapping. No roles from client claims. */
export class AccessSessions implements SessionProvider {
  private bindings: AccessBinding[];
  private issuer: string;
  constructor(
    issuer: string,
    private audience: string,
    rawBindings: string,
    private fetcher = fetch,
    private now = Date.now
  ) {
    const u = new URL(issuer);
    if (
      u.protocol !== 'https:' ||
      !/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(u.hostname) ||
      u.pathname !== '/' ||
      u.username ||
      u.password ||
      u.port ||
      u.search ||
      u.hash ||
      !audience.trim()
    )
      throw new Error('invalid_access_configuration');
    this.issuer = u.origin;
    const parsed: unknown = JSON.parse(rawBindings);
    if (!Array.isArray(parsed) || !parsed.length || parsed.length > 1000)
      throw new Error('invalid_access_bindings');
    this.bindings = parsed as AccessBinding[];
    const unique = new Set<string>();
    for (const b of this.bindings) {
      if (
        !b ||
        typeof b.subject !== 'string' ||
        !b.subject ||
        b.subject.length > 255 ||
        typeof b.userId !== 'string' ||
        !b.userId ||
        b.userId.length > 255 ||
        typeof b.tenantId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(b.tenantId) ||
        !roles.has(b.role) ||
        unique.has(b.subject)
      )
        throw new Error('invalid_access_bindings');
      unique.add(b.subject);
    }
  }

  async verify(token: string | null): Promise<Session | null> {
    try {
      if (!token || token.length > 16000) return null;
      const parts = token.split('.');
      if (parts.length !== 3) return null;
      const [head, body, signature] = parts;
      const h = object(head);
      const p = object(body);
      const now = Math.floor(this.now() / 1000);
      if (
        h.alg !== 'RS256' ||
        typeof h.kid !== 'string' ||
        p.iss !== this.issuer ||
        !Array.isArray(p.aud) ||
        !p.aud.includes(this.audience) ||
        typeof p.exp !== 'number' ||
        !Number.isFinite(p.exp) ||
        p.exp <= now ||
        typeof p.iat !== 'number' ||
        !Number.isFinite(p.iat) ||
        p.iat > now + 60 ||
        (p.nbf !== undefined && (typeof p.nbf !== 'number' || !Number.isFinite(p.nbf) || p.nbf > now)) ||
        typeof p.sub !== 'string' ||
        p.type !== 'app'
      )
        return null;
      const binding = this.bindings.find((b) => b.subject === p.sub);
      if (!binding) return null;
      const response = await this.fetcher(this.issuer + '/cdn-cgi/access/certs', {
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) return null;
      const data = (await response.json()) as { keys?: Array<JsonWebKey & { kid?: string }> };
      const matches =
        data.keys?.filter(
          (k) =>
            k.kid === h.kid &&
            k.kty === 'RSA' &&
            (k.alg === undefined || k.alg === 'RS256') &&
            (k.use === undefined || k.use === 'sig')
        ) ?? [];
      if (matches.length !== 1) return null;
      const key = await crypto.subtle.importKey(
        'jwk',
        matches[0],
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      const signed = new TextEncoder().encode(head + '.' + body);
      if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(signature), signed))) return null;
      return {
        tenantId: binding.tenantId,
        userId: binding.userId,
        role: binding.role,
        provider: 'cloudflare-access',
      };
    } catch {
      return null;
    }
  }
}
