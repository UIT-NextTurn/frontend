/** @jest-environment node */

import { createHmac } from 'node:crypto';

import { parseCustomerSessionSecret } from '@/lib/env';

import { signHmacToken, verifyHmacToken } from './signed-token';

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const SECRET_V2_WITH_V1 = 'v2:22222222222222222222222222222222,v1:11111111111111111111111111111111';

describe('signed-token', () => {
  const configV1 = parseCustomerSessionSecret(SECRET_V1);
  const configV2 = parseCustomerSessionSecret(SECRET_V2_WITH_V1);

  it('signs and verifies unprefixed tokens in kid.payloadB64.signatureB64 format and supports key rotation', () => {
    const payload = { v: 1, tenantCode: 'pk-alpha', count: 42 };
    const tokenV1 = signHmacToken(payload, { secretConfig: configV1 });

    const parts = tokenV1.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('v1');

    const expectedPayloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const expectedSig = createHmac('sha256', configV1.activeSecret)
      .update(`v1.${expectedPayloadB64}`, 'utf8')
      .digest('base64url');
    expect(tokenV1).toBe(`v1.${expectedPayloadB64}.${expectedSig}`);

    expect(verifyHmacToken(tokenV1, { secretConfig: configV1 })).toEqual({
      ok: true,
      payload,
      keyId: 'v1',
    });
    expect(verifyHmacToken(`  ${tokenV1}  `, { secretConfig: configV2 })).toEqual({
      ok: true,
      payload,
      keyId: 'v1',
    });

    const tokenV2 = signHmacToken(payload, { secretConfig: configV2 });
    expect(tokenV2.startsWith('v2.')).toBe(true);
    expect(verifyHmacToken(tokenV2, { secretConfig: configV2 })).toEqual({
      ok: true,
      payload,
      keyId: 'v2',
    });
    expect(verifyHmacToken(tokenV2, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('supports optional domainPrefix without altering the 3-segment wire format', () => {
    const payload = { kind: 'nt.widget.v1', sessionId: 'sess-1' };
    const token = signHmacToken(payload, {
      secretConfig: configV1,
      domainPrefix: 'nt.widget.v1',
    });

    const parts = token.split('.');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('v1');

    const expectedPayloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const expectedSig = createHmac('sha256', configV1.activeSecret)
      .update(`nt.widget.v1.v1.${expectedPayloadB64}`, 'utf8')
      .digest('base64url');
    expect(token).toBe(`v1.${expectedPayloadB64}.${expectedSig}`);

    expect(
      verifyHmacToken(token, { secretConfig: configV1, domainPrefix: 'nt.widget.v1' })
    ).toEqual({
      ok: true,
      payload,
      keyId: 'v1',
    });

    // Rejects cross-domain and unprefixed verification
    expect(verifyHmacToken(token, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken(token, { secretConfig: configV1, domainPrefix: 'nt.other.v1' })).toEqual(
      {
        ok: false,
        reason: 'invalid',
      }
    );
  });

  it('returns missing for undefined, empty, or whitespace-only tokens', () => {
    expect(verifyHmacToken(undefined, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(verifyHmacToken('', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(verifyHmacToken('   \t\n ', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'missing',
    });
  });

  it('returns invalid for malformed segment counts or empty segments', () => {
    expect(verifyHmacToken('not-a-token', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken('v1.onlytwo', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken('v1.a.b.c', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken('.payload.sig', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken('v1..sig', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken('v1.payload.', { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('returns invalid for unknown or prototype key IDs', () => {
    const token = signHmacToken({ ok: true }, { secretConfig: configV1 });
    const [, payloadB64, sig] = token.split('.');

    expect(verifyHmacToken(`unknown.${payloadB64}.${sig}`, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken(`toString.${payloadB64}.${sig}`, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken(`__proto__.${payloadB64}.${sig}`, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('returns invalid for tampered signatures (same length or different length)', () => {
    const token = signHmacToken({ ok: true }, { secretConfig: configV1 });
    const [keyId, payloadB64, sig] = token.split('.');
    const flippedLastChar = sig.endsWith('a') ? 'b' : 'a';
    const sameLengthTampered = `${keyId}.${payloadB64}.${sig.slice(0, -1)}${flippedLastChar}`;
    const shorterTampered = `${keyId}.${payloadB64}.${sig.slice(0, -4)}`;

    expect(verifyHmacToken(sameLengthTampered, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    expect(verifyHmacToken(shorterTampered, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('returns invalid when a validly signed payload is not valid JSON', () => {
    const invalidJsonB64 = Buffer.from('{not-json', 'utf8').toString('base64url');
    const sig = createHmac('sha256', configV1.activeSecret)
      .update(`v1.${invalidJsonB64}`, 'utf8')
      .digest('base64url');

    expect(verifyHmacToken(`v1.${invalidJsonB64}.${sig}`, { secretConfig: configV1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
  });

  it('falls back to process.env CUSTOMER_SESSION_SECRET when secretConfig is omitted', () => {
    const originalEnv = process.env;
    try {
      process.env = { ...originalEnv, CUSTOMER_SESSION_SECRET: SECRET_V1 };
      const token = signHmacToken({ hello: 'world' });
      expect(verifyHmacToken(token)).toEqual({
        ok: true,
        payload: { hello: 'world' },
        keyId: 'v1',
      });
    } finally {
      process.env = originalEnv;
    }
  });
});
