/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  LOOKUP_ATTESTATION_COOKIE_NAME,
  LOOKUP_ATTESTATION_TTL_SECONDS,
  clearLookupAttestation,
  getLookupAttestationCookieName,
  isLookupAttestationForTenant,
  issueLookupAttestation,
  readLookupAttestation,
  signLookupAttestation,
} from './lookup-attestation';

const SECRET = 'v1:11111111111111111111111111111111';
const NOW = new Date('2026-12-11T09:00:00.000Z');

const baseInput = {
  tenantCode: 'pk-alpha',
  appointmentCode: 'APT-20261211-0007',
  customerPhone: '0912345678',
  now: NOW,
};

describe('lookup attestation', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, CUSTOMER_SESSION_SECRET: SECRET };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('signs and verifies a tenant-scoped attestation for 15 minutes', async () => {
    const raw = await signLookupAttestation(baseInput);
    const verified = await readLookupAttestation(raw, {
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      now: new Date(NOW.getTime() + 60_000),
    });

    const issuedAtSec = Math.floor(NOW.getTime() / 1000);
    expect(LOOKUP_ATTESTATION_TTL_SECONDS).toBe(900);
    expect(verified).toMatchObject({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
      issuedAt: issuedAtSec,
      expiresAt: issuedAtSec + 900,
    });
  });

  it('rejects tampered, expired, and cross-appointment attestations', async () => {
    const raw = await signLookupAttestation(baseInput);
    const [header, payload, signature] = raw.split('.');
    const tampered = `${header}.${payload}.${signature?.slice(0, -2)}xx`;

    expect(
      await readLookupAttestation(tampered, {
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        now: NOW,
      })
    ).toBeNull();

    expect(
      await readLookupAttestation(raw, {
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        now: new Date(NOW.getTime() + 900_001),
      })
    ).toBeNull();

    expect(
      await readLookupAttestation(raw, {
        tenantCode: 'pk-beta',
        appointmentCode: 'APT-20261211-0007',
        now: NOW,
      })
    ).toBeNull();

    expect(
      await readLookupAttestation(raw, {
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0008',
        now: NOW,
      })
    ).toBeNull();
  });

  it('writes a tenant-scoped httpOnly, short-lived cookie and can clear tenant and legacy cookies', async () => {
    const response = NextResponse.json({ success: true });
    const alphaCookieName = getLookupAttestationCookieName('pk-alpha');

    const attestation = await issueLookupAttestation(response, baseInput);
    expect(attestation.appointmentCode).toBe('APT-20261211-0007');

    const setCookie = response.headers.getSetCookie().find((header) => {
      return header.startsWith(`${alphaCookieName}=`);
    });
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('Max-Age=900');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=lax');

    const raw = await signLookupAttestation(baseInput);
    expect(await isLookupAttestationForTenant(raw, 'pk-alpha')).toBe(true);
    expect(await isLookupAttestationForTenant(raw, 'pk-beta')).toBe(false);

    clearLookupAttestation(response, 'pk-alpha');
    const cleared = response.headers.getSetCookie().find((header) => {
      return header.startsWith(`${alphaCookieName}=`);
    });
    expect(cleared).toContain('Max-Age=0');

    clearLookupAttestation(response);
    const clearedLegacy = response.headers.getSetCookie().find((header) => {
      return header.startsWith(`${LOOKUP_ATTESTATION_COOKIE_NAME}=`);
    });
    expect(clearedLegacy).toContain('Max-Age=0');
  });

  it('returns null when cookies are empty or the secret is unavailable', async () => {
    expect(
      await readLookupAttestation(undefined, {
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
      })
    ).toBeNull();

    process.env = { ...originalEnv, CUSTOMER_SESSION_SECRET: '' };
    await expect(signLookupAttestation(baseInput)).rejects.toThrow();
  });
});
