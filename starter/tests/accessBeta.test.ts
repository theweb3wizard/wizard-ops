import { describe, expect, it, beforeAll } from 'vitest';
import { AccessSessions } from '../packages/auth/src/access.js';
const issuer = 'https://team.cloudflareaccess.com';
const aud = 'test-audience';
const tenantId = '00000000-0000-0000-0000-000000000001';
const subject = 'signed-subject';
const bindings = JSON.stringify([{ subject, userId: 'owner-user', tenantId, role: 'viewer' }]);
const now = Date.now();
const base = {
  iss: issuer,
  aud: [aud],
  sub: subject,
  iat: Math.floor(now / 1000) - 1,
  exp: Math.floor(now / 1000) + 60,
  type: 'app',
  role: 'owner',
};
let keys: CryptoKeyPair, jwk: JsonWebKey;
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}
const enc = (obj: unknown) => encode(new TextEncoder().encode(JSON.stringify(obj)));
beforeAll(async () => {
  keys = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  jwk = await crypto.subtle.exportKey('jwk', keys.publicKey);
});
async function jwt(payload: object, header = { alg: 'RS256', kid: 'key-1' }) {
  const prefix = enc(header) + '.' + enc(payload);
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    keys.privateKey,
    new TextEncoder().encode(prefix)
  );
  return prefix + '.' + encode(new Uint8Array(sig));
}
const fakeFetch = (async () =>
  new Response(JSON.stringify({ keys: [{ ...jwk, kid: 'key-1', alg: 'RS256' }] }))) as typeof fetch;
const create = () => new AccessSessions(issuer, aud, bindings, fakeFetch, () => now);
describe('managed Access verification', () => {
  it('verifies real RSA signature and uses serverbound tenant + role, not token role', async () => {
    expect(await create().verify(await jwt(base))).toEqual({
      provider: 'cloudflare-access',
      userId: 'owner-user',
      tenantId,
      role: 'viewer',
    });
  });
  it.each([
    { iss: 'https://other.cloudflareaccess.com' },
    { aud: ['wrong'] },
    { sub: 'different-user' },
    { exp: Math.floor(now / 1000) - 1 },
    { iat: Math.floor(now / 1000) + 300 },
    { nbf: Math.floor(now / 1000) + 1 },
    { type: 'org' },
  ])('rejects invalid claims %s', async (override) =>
    expect(await create().verify(await jwt({ ...base, ...override }))).toBeNull()
  );
  it('rejects unsupported algorithms, tampered signatures, unknown keys, dev token', async () => {
    for (const t of [
      await jwt(base, { alg: 'none', kid: 'key-1' }),
      await jwt(base, { alg: 'RS256', kid: 'missing' }),
      'dev-a-owner-a',
      'x.y.z',
    ])
      expect(await create().verify(t)).toBeNull();
    const t = await jwt(base);
    expect(await create().verify(t.slice(0, t.lastIndexOf('.') + 1) + 'A'.repeat(342))).toBeNull();
  });
  it('fails closed if cert fetch unavailable; rejects bogus issuer or binding', async () => {
    const down = async () => {
      throw Error('offline');
    };
    expect(
      await new AccessSessions(issuer, aud, bindings, down as typeof fetch, () => now).verify(await jwt(base))
    ).toBeNull();
    expect(() => new AccessSessions('https://example.com', aud, bindings)).toThrow();
    expect(
      () =>
        new AccessSessions(
          issuer,
          aud,
          JSON.stringify([{ subject, tenantId: 'not-uuid', userId: 'u', role: 'owner' }])
        )
    ).toThrow();
  });
});
