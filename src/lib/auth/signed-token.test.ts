/** @jest-environment node */

import { createHmac } from 'node:crypto';

import { decodeJwt, decodeProtectedHeader } from 'jose';

import { parseCustomerSessionSecret } from '@/lib/env';

import { signSignedToken, verifySignedToken } from './signed-token';

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const SECRET_V2_WITH_V1 = 'v2:22222222222222222222222222222222,v1:11111111111111111111111111111111';

function buildLegacyToken(
  payload: unknown,
  keyId: string,
  secret: string,
  domainPrefix?: string
): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = domainPrefix
    ? `${domainPrefix}.${keyId}.${payloadB64}`
    : `${keyId}.${payloadB64}`;
  const sig = createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');
  return `${keyId}.${payloadB64}.${sig}`;
}

describe('signed-token', () => {
  const configV1 = parseCustomerSessionSecret(SECRET_V1);
  const configV2 = parseCustomerSessionSecret(SECRET_V2_WITH_V1);
  const issuedAtSec = 1_796_470_000;
  const expiresAtSec = issuedAtSec + 900;
  const withinWindow = new Date((issuedAtSec + 60) * 1000);

  it('signs and verifies HS256 JWS tokens with kid, typ, iat, and exp claims and supports key rotation', async () => {
    const payload = { v: 1, tenantCode: 'pk-alpha', count: 42 };
    const tokenV1 = await signSignedToken(payload, {
      secretConfig: configV1,
      domain: 'nt.customer.v1',
      issuedAtSec,
      expiresAtSec,
    });

    expect(tokenV1.split('.')).toHaveLength(3);
    expect(decodeProtectedHeader(tokenV1)).toEqual({
      alg: 'HS256',
      kid: 'v1',
      typ: 'nt.customer.v1',
    });
    expect(decodeJwt(tokenV1)).toEqual({
      ...payload,
      iat: issuedAtSec,
      exp: expiresAtSec,
    });

    expect(
      await verifySignedToken(tokenV1, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({
      ok: true,
      payload: { ...payload, iat: issuedAtSec, exp: expiresAtSec },
      keyId: 'v1',
      format: 'jws',
    });

    expect(
      await verifySignedToken(`  ${tokenV1}  `, {
        secretConfig: configV2,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({
      ok: true,
      payload: { ...payload, iat: issuedAtSec, exp: expiresAtSec },
      keyId: 'v1',
      format: 'jws',
    });

    const tokenV2 = await signSignedToken(payload, {
      secretConfig: configV2,
      domain: 'nt.customer.v1',
      issuedAtSec,
      expiresAtSec,
    });
    expect(decodeProtectedHeader(tokenV2).kid).toBe('v2');
    expect(
      await verifySignedToken(tokenV2, {
        secretConfig: configV2,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({
      ok: true,
      payload: { ...payload, iat: issuedAtSec, exp: expiresAtSec },
      keyId: 'v2',
      format: 'jws',
    });
    expect(
      await verifySignedToken(tokenV2, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('enforces domain separation via JWS typ header and enforces exp claim automatically', async () => {
    const token = await signSignedToken(
      { kind: 'nt.widget.v1', sessionId: 'sess-1' },
      {
        secretConfig: configV1,
        domain: 'nt.widget.v1',
        issuedAtSec,
        expiresAtSec,
      }
    );

    expect(
      await verifySignedToken(token, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({
      ok: false,
      reason: 'invalid',
    });

    const expiredResult = await verifySignedToken(token, {
      secretConfig: configV1,
      domain: 'nt.widget.v1',
      now: new Date(expiresAtSec * 1000),
    });
    expect(expiredResult).toEqual({
      ok: false,
      reason: 'expired',
      expiredPayload: {
        kind: 'nt.widget.v1',
        sessionId: 'sess-1',
        iat: issuedAtSec,
        exp: expiresAtSec,
      },
    });
  });

  it('supports isolated dual-read fallback for legacy kid.payload.sig tokens only when allowLegacy is true', async () => {
    const payload = { v: 1, tenantCode: 'pk-alpha' };
    const legacyToken = buildLegacyToken(payload, 'v1', configV1.activeSecret);

    // Rejected when allowLegacy is omitted/false
    expect(
      await verifySignedToken(legacyToken, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    // Accepted when allowLegacy is true (including across key rotation)
    expect(
      await verifySignedToken(legacyToken, {
        secretConfig: configV2,
        domain: 'nt.customer.v1',
        allowLegacy: true,
      })
    ).toEqual({
      ok: true,
      payload,
      keyId: 'v1',
      format: 'legacy',
    });

    // Legacy domainPrefix isolation
    const prefixedLegacy = buildLegacyToken(payload, 'v1', configV1.activeSecret, 'nt.widget.v1');
    expect(
      await verifySignedToken(prefixedLegacy, {
        secretConfig: configV1,
        domain: 'nt.widget.v1',
        allowLegacy: true,
        legacyDomainPrefix: 'nt.widget.v1',
      })
    ).toEqual({
      ok: true,
      payload,
      keyId: 'v1',
      format: 'legacy',
    });
    expect(
      await verifySignedToken(prefixedLegacy, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        allowLegacy: true,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    // Legacy invalid JSON payload rejected
    const invalidJsonB64 = Buffer.from('{not-json', 'utf8').toString('base64url');
    const badJsonSig = createHmac('sha256', configV1.activeSecret)
      .update(`v1.${invalidJsonB64}`, 'utf8')
      .digest('base64url');
    expect(
      await verifySignedToken(`v1.${invalidJsonB64}.${badJsonSig}`, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        allowLegacy: true,
      })
    ).toEqual({ ok: false, reason: 'invalid' });
  });

  it('returns missing for undefined, empty, or whitespace-only tokens', async () => {
    expect(
      await verifySignedToken(undefined, { secretConfig: configV1, domain: 'nt.customer.v1' })
    ).toEqual({ ok: false, reason: 'missing' });
    expect(
      await verifySignedToken('', { secretConfig: configV1, domain: 'nt.customer.v1' })
    ).toEqual({ ok: false, reason: 'missing' });
    expect(
      await verifySignedToken('   \t\n ', { secretConfig: configV1, domain: 'nt.customer.v1' })
    ).toEqual({ ok: false, reason: 'missing' });
  });

  it('returns invalid for malformed segment counts, empty segments, unknown/prototype kids, and tampered signatures', async () => {
    const token = await signSignedToken(
      { ok: true },
      {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        issuedAtSec,
        expiresAtSec,
      }
    );
    const [headerB64, payloadB64, sig] = token.split('.');

    for (const malformed of [
      'not-a-token',
      'v1.onlytwo',
      'v1.a.b.c',
      '.payload.sig',
      'v1..sig',
      'v1.payload.',
    ]) {
      expect(
        await verifySignedToken(malformed, {
          secretConfig: configV1,
          domain: 'nt.customer.v1',
          allowLegacy: true,
        })
      ).toEqual({ ok: false, reason: 'invalid' });
    }

    for (const badKid of ['unknown', 'toString', '__proto__']) {
      expect(
        await verifySignedToken(`${badKid}.${payloadB64}.${sig}`, {
          secretConfig: configV1,
          domain: 'nt.customer.v1',
          allowLegacy: true,
        })
      ).toEqual({ ok: false, reason: 'invalid' });
    }

    const flippedLastChar = sig.endsWith('a') ? 'b' : 'a';
    expect(
      await verifySignedToken(`${headerB64}.${payloadB64}.${sig.slice(0, -1)}${flippedLastChar}`, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({ ok: false, reason: 'invalid' });

    expect(
      await verifySignedToken(`${headerB64}.${payloadB64}.${sig.slice(0, -4)}`, {
        secretConfig: configV1,
        domain: 'nt.customer.v1',
        now: withinWindow,
      })
    ).toEqual({ ok: false, reason: 'invalid' });
  });

  it('falls back to process.env CUSTOMER_SESSION_SECRET when secretConfig is omitted', async () => {
    const originalEnv = process.env;
    try {
      process.env = { ...originalEnv, CUSTOMER_SESSION_SECRET: SECRET_V1 };
      const nowSec = Math.floor(Date.now() / 1000);
      const token = await signSignedToken(
        { hello: 'world' },
        { domain: 'nt.customer.v1', issuedAtSec: nowSec, expiresAtSec: nowSec + 300 }
      );
      expect(await verifySignedToken(token, { domain: 'nt.customer.v1' })).toEqual({
        ok: true,
        payload: { hello: 'world', iat: nowSec, exp: nowSec + 300 },
        keyId: 'v1',
        format: 'jws',
      });
    } finally {
      process.env = originalEnv;
    }
  });
});
