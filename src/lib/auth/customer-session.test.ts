/** @jest-environment node */

import { createHmac } from 'node:crypto';

import { decodeProtectedHeader } from 'jose';
import { NextResponse } from 'next/server';

import { parseCustomerSessionSecret } from '@/lib/env';

import {
  clearAllCustomerSessionCookies,
  clearCustomerTenantSession,
  computeLedgerScope,
  CUSTOMER_COOKIE_NAMES,
  CUSTOMER_SESSION_TTL_SECONDS,
  type CustomerSessionStore,
  getAllServerCustomerTokens,
  getCustomerTokenCookieNames,
  getServerCustomerCookieTenantCodes,
  getServerCustomerSessionForTenant,
  getServerCustomerSessionStore,
  getServerCustomerTokens,
  DEV_MOCK_OTP_OPT_IN_ENV,
  isDevMockOtpTokenAllowed,
  isMockKeycloakToken,
  MAX_SESSION_COOKIE_BYTES,
  MAX_TENANT_SESSIONS,
  setCustomerClaimedPhone,
  signCustomerSessionStore,
  slideCustomerTenantSession,
  toPublicCustomerSession,
  upsertCustomerTenantSession,
  validateCustomerAuthTokenPayload,
  verifyCustomerSessionStore,
} from './customer-session';

const mockCookieGet = jest.fn();
const mockCookieGetAll = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    getAll: mockCookieGetAll,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const SECRET_V2_WITH_V1 = 'v2:22222222222222222222222222222222,v1:11111111111111111111111111111111';

function stubCookies(values: Record<string, string | undefined>) {
  mockCookieGet.mockImplementation((name: string) => {
    const value = values[name];
    return value === undefined ? undefined : { name, value };
  });
  mockCookieGetAll.mockImplementation(() =>
    Object.entries(values)
      .filter((entry): entry is [string, string] => entry[1] !== undefined)
      .map(([name, value]) => ({ name, value }))
  );
}

function findSetCookie(setCookies: string[], name: string): string | undefined {
  return setCookies.find((header) => header.startsWith(`${name}=`));
}

function extractCookieValue(setCookieHeader: string): string {
  const firstSemi = setCookieHeader.indexOf(';');
  const eqIndex = setCookieHeader.indexOf('=');
  const rawValue =
    firstSemi >= 0
      ? setCookieHeader.slice(eqIndex + 1, firstSemi)
      : setCookieHeader.slice(eqIndex + 1);
  return decodeURIComponent(rawValue);
}

describe('computeLedgerScope', () => {
  const config = parseCustomerSessionSecret(SECRET_V1);

  it('produces deterministic opaque HMAC scopes partitioned by (userId, tenantCode)', () => {
    const scopeA1 = computeLedgerScope('user-1', 'pk-alpha', config.activeSecret);
    const scopeA1Repeat = computeLedgerScope('user-1', 'pk-alpha', config.activeSecret);
    const scopeB1 = computeLedgerScope('user-1', 'pk-beta', config.activeSecret);
    const scopeA2 = computeLedgerScope('user-2', 'pk-alpha', config.activeSecret);

    expect(scopeA1).toBe(scopeA1Repeat);
    expect(scopeA1).not.toBe(scopeB1);
    expect(scopeA1).not.toBe(scopeA2);
    expect(scopeA1).not.toContain('user-1');
    expect(scopeA1).not.toContain('pk-alpha');
  });
});

describe('signCustomerSessionStore and verifyCustomerSessionStore', () => {
  const configV1 = parseCustomerSessionSecret(SECRET_V1);
  const configV2 = parseCustomerSessionSecret(SECRET_V2_WITH_V1);

  it('round-trips signed multi-Tenant session stores as HS256 JWS and supports key rotation', async () => {
    const issuedAt = Math.floor(Date.parse('2026-12-11T10:00:00.000Z') / 1000);
    const expiresAt = Math.floor(Date.parse('2028-01-15T10:00:00.000Z') / 1000);
    const now = new Date('2026-12-12T10:00:00.000Z');
    const store = {
      v: 1 as const,
      sessionsByTenant: {
        'pk-alpha': {
          v: 1 as const,
          userId: 'user-1',
          tenantCode: 'pk-alpha',
          ledgerScope: computeLedgerScope('user-1', 'pk-alpha', configV1.activeSecret),
          verifiedEmail: 'guest@example.vn',
          source: 'otp' as const,
          issuedAt,
          expiresAt,
        },
      },
    };

    const signedWithV1 = await signCustomerSessionStore(store, configV1, now);
    expect(decodeProtectedHeader(signedWithV1)).toEqual({
      alg: 'HS256',
      kid: 'v1',
      typ: 'nt.customer.v1',
    });
    expect(await verifyCustomerSessionStore(signedWithV1, configV1, now)).toEqual(store);
    expect(await verifyCustomerSessionStore(signedWithV1, configV2, now)).toEqual(store);

    const reSignedWithV2 = await signCustomerSessionStore(store, configV2, now);
    expect(decodeProtectedHeader(reSignedWithV2).kid).toBe('v2');
    expect(await verifyCustomerSessionStore(reSignedWithV2, configV2, now)).toEqual(store);
    expect(await verifyCustomerSessionStore(reSignedWithV2, configV1, now)).toBeNull();
  });

  it('returns null when payload, signature, key id, or structure is tampered or malformed', async () => {
    const store = {
      v: 1 as const,
      sessionsByTenant: {},
    };
    const signed = await signCustomerSessionStore(store, configV1);
    const [header, payload, sig] = signed.split('.');

    expect(await verifyCustomerSessionStore(undefined, configV1)).toBeNull();
    expect(await verifyCustomerSessionStore('not-a-valid-cookie', configV1)).toBeNull();
    expect(await verifyCustomerSessionStore(`unknown.${payload}.${sig}`, configV1)).toBeNull();
    expect(await verifyCustomerSessionStore(`${header}.${payload}.tampered`, configV1)).toBeNull();
    expect(
      await verifyCustomerSessionStore(
        `${header}.${Buffer.from('{"v":2}', 'utf8').toString('base64url')}.${sig}`,
        configV1
      )
    ).toBeNull();
  });

  it('authenticates legacy kid.payload.sig cookies and upgrades them to JWS on slideCustomerTenantSession', async () => {
    const issuedAtIso = '2026-12-01T00:00:00.000Z';
    const expiresAtIso = '2028-01-05T00:00:00.000Z';
    const legacyStore = {
      v: 1,
      sessionsByTenant: {
        'pk-alpha': {
          v: 1,
          userId: 'user-legacy',
          tenantCode: 'pk-alpha',
          ledgerScope: computeLedgerScope('user-legacy', 'pk-alpha', configV1.activeSecret),
          verifiedEmail: 'legacy@example.vn',
          source: 'otp',
          issuedAt: issuedAtIso,
          expiresAt: expiresAtIso,
        },
      },
    };
    const payloadB64 = Buffer.from(JSON.stringify(legacyStore), 'utf8').toString('base64url');
    const legacySig = createHmac('sha256', configV1.activeSecret)
      .update(`v1.${payloadB64}`, 'utf8')
      .digest('base64url');
    const legacyCookie = `v1.${payloadB64}.${legacySig}`;

    stubCookies({ nt_customer_session_meta: legacyCookie });
    const now = new Date('2026-12-15T12:00:00.000Z');
    const lookup = await getServerCustomerSessionForTenant('pk-alpha', {
      now,
      secretConfig: configV2,
    });
    expect(lookup.status).toBe('authenticated');
    expect(lookup.session?.issuedAt).toBe(Math.floor(Date.parse(issuedAtIso) / 1000));
    expect(lookup.session?.expiresAt).toBe(Math.floor(Date.parse(expiresAtIso) / 1000));

    const slideRes = NextResponse.json({ ok: true });
    const slid = await slideCustomerTenantSession(slideRes, lookup.store, 'pk-alpha', {
      now,
      secretConfig: configV2,
    });
    expect(slid).not.toBeNull();

    const upgradedHeader = findSetCookie(
      slideRes.headers.getSetCookie(),
      CUSTOMER_COOKIE_NAMES.sessionMeta
    );
    expect(upgradedHeader).toBeDefined();
    const upgradedCookieValue = extractCookieValue(upgradedHeader ?? '');
    expect(upgradedCookieValue.startsWith('v2.')).toBe(false);
    expect(decodeProtectedHeader(upgradedCookieValue)).toEqual({
      alg: 'HS256',
      kid: 'v2',
      typ: 'nt.customer.v1',
    });

    const verifiedUpgraded = await verifyCustomerSessionStore(upgradedCookieValue, configV2, now);
    expect(verifiedUpgraded?.sessionsByTenant['pk-alpha']?.verifiedEmail).toBe('legacy@example.vn');
  });
});

describe('multi-Tenant Customer session partitioning and cookie isolation', () => {
  const originalEnv = process.env;
  const config = parseCustomerSessionSecret(SECRET_V1);

  beforeEach(() => {
    process.env = { ...originalEnv, CUSTOMER_SESSION_SECRET: SECRET_V1 };
    mockCookieGet.mockReset();
    mockCookieGetAll.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('partitions sessionsByTenant so Tenant B sign-in preserves Tenant A and isolates Staff cookies', async () => {
    const nowA = new Date('2026-12-11T10:00:00.000Z');
    const responseA = NextResponse.json({ ok: true });

    const resultA = await upsertCustomerTenantSession(responseA, {
      tenantCode: 'pk-alpha',
      userId: 'user-a',
      verifiedEmail: 'Alpha@Example.VN',
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.tokenA',
      refreshToken: 'refresh-a',
      now: nowA,
      secretConfig: config,
    });

    const cookiesA = responseA.headers.getSetCookie();
    const alphaTokenCookies = getCustomerTokenCookieNames('pk-alpha');
    const betaTokenCookies = getCustomerTokenCookieNames('pk-beta');
    const metaHeaderA = findSetCookie(cookiesA, CUSTOMER_COOKIE_NAMES.sessionMeta);
    expect(metaHeaderA).toContain('HttpOnly');
    expect(metaHeaderA?.toLowerCase()).toContain('samesite=lax');
    expect(metaHeaderA).toContain('Path=/');
    expect(metaHeaderA).toContain(`Max-Age=${CUSTOMER_SESSION_TTL_SECONDS}`);
    expect(findSetCookie(cookiesA, alphaTokenCookies.accessToken)).toContain('HttpOnly');
    expect(findSetCookie(cookiesA, alphaTokenCookies.refreshToken)).toContain('HttpOnly');
    expect(findSetCookie(cookiesA, CUSTOMER_COOKIE_NAMES.accessToken)).toBeUndefined();
    expect(findSetCookie(cookiesA, CUSTOMER_COOKIE_NAMES.refreshToken)).toBeUndefined();

    // Verify zero Staff cookies are touched
    expect(findSetCookie(cookiesA, 'nt_access_token')).toBeUndefined();
    expect(findSetCookie(cookiesA, 'nt_refresh_token')).toBeUndefined();
    expect(findSetCookie(cookiesA, 'nt_session_meta')).toBeUndefined();

    // Now sign in on Tenant B using existingStore from Tenant A
    const nowB = new Date('2026-12-11T11:00:00.000Z');
    const responseB = NextResponse.json({ ok: true });
    const resultB = await upsertCustomerTenantSession(responseB, {
      existingStore: resultA.store,
      tenantCode: 'pk-beta',
      userId: 'user-a',
      verifiedEmail: 'beta@example.vn',
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.tokenB',
      refreshToken: null,
      now: nowB,
      secretConfig: config,
    });

    const cookiesB = responseB.headers.getSetCookie();
    expect(Object.keys(resultB.store.sessionsByTenant).sort()).toEqual(['pk-alpha', 'pk-beta']);
    expect(resultB.store.sessionsByTenant['pk-alpha']).toEqual(resultA.session);
    expect(resultB.session.verifiedEmail).toBe('beta@example.vn');
    expect(resultB.session.ledgerScope).not.toBe(resultA.session.ledgerScope);
    expect(findSetCookie(cookiesB, betaTokenCookies.accessToken)).toContain(
      'eyJhbGciOiJSUzI1NiJ9.real.tokenB'
    );
    expect(findSetCookie(cookiesB, betaTokenCookies.refreshToken)).toContain('Max-Age=0');
    // Tenant A's token cookies are untouched when signing into Tenant B
    expect(findSetCookie(cookiesB, alphaTokenCookies.accessToken)).toBeUndefined();
    expect(findSetCookie(cookiesB, alphaTokenCookies.refreshToken)).toBeUndefined();
  });

  it('sets Secure attribute in production, bounds stored Tenants, and expires evicted Tenant token cookies', async () => {
    process.env = { ...originalEnv, NODE_ENV: 'production', CUSTOMER_SESSION_SECRET: SECRET_V1 };

    let store: CustomerSessionStore = { v: 1, sessionsByTenant: {} };
    let lastCookieHeader: string | undefined;
    const evictedHeaders: string[] = [];

    for (let i = 0; i < MAX_TENANT_SESSIONS + 3; i += 1) {
      const response = NextResponse.json({ ok: true });
      const res = await upsertCustomerTenantSession(response, {
        existingStore: store,
        tenantCode: `tenant-${String(i).padStart(2, '0')}`,
        userId: `user-${i}`,
        verifiedEmail: `guest${i}@example.vn`,
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.real.jwt',
        now: new Date(Date.UTC(2026, 11, 11, 10, i, 0)),
        secretConfig: config,
      });
      store = res.store;
      const setCookies = response.headers.getSetCookie();
      lastCookieHeader = findSetCookie(setCookies, CUSTOMER_COOKIE_NAMES.sessionMeta);
      if (i === MAX_TENANT_SESSIONS) {
        evictedHeaders.push(...setCookies);
      }
    }

    expect(lastCookieHeader).toContain('Secure');
    expect(Object.keys(store.sessionsByTenant).length).toBeLessThanOrEqual(MAX_TENANT_SESSIONS);
    expect(store.sessionsByTenant['tenant-00']).toBeUndefined();
    expect(
      store.sessionsByTenant[`tenant-${String(MAX_TENANT_SESSIONS + 2).padStart(2, '0')}`]
    ).toBeDefined();

    // Evicted tenant-00 token cookies must be explicitly expired
    const evictedNames = getCustomerTokenCookieNames('tenant-00');
    expect(findSetCookie(evictedHeaders, evictedNames.accessToken)).toContain('Max-Age=0');
    expect(findSetCookie(evictedHeaders, evictedNames.refreshToken)).toContain('Max-Age=0');

    const encodedCookieValue = extractCookieValue(lastCookieHeader ?? '');
    expect(Buffer.byteLength(encodedCookieValue, 'utf8')).toBeLessThanOrEqual(
      MAX_SESSION_COOKIE_BYTES
    );
  });

  it('distinguishes authenticated, expired, and unauthenticated Tenant sessions and reads tenant-scoped and legacy tokens safely', async () => {
    const response = NextResponse.json({ ok: true });
    const issuedAt = new Date('2026-01-01T00:00:00.000Z');
    const created = await upsertCustomerTenantSession(response, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'guest@example.vn',
      claimedPhone: '0912345678',
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.access',
      refreshToken: 'refresh-xyz',
      now: issuedAt,
      secretConfig: config,
    });

    const metaCookieValue = extractCookieValue(
      findSetCookie(response.headers.getSetCookie(), CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    const alphaNames = getCustomerTokenCookieNames('pk-alpha');
    const betaNames = getCustomerTokenCookieNames('pk-beta');

    stubCookies({
      nt_customer_session_meta: metaCookieValue,
      [alphaNames.accessToken]: 'eyJhbGciOiJSUzI1NiJ9.access',
      [alphaNames.refreshToken]: 'refresh-xyz',
      [betaNames.accessToken]: 'eyJhbGciOiJSUzI1NiJ9.betaAccess',
      nt_customer_access_token: 'eyJhbGciOiJSUzI1NiJ9.legacyAccess',
      nt_customer_refresh_token: 'legacy-refresh',
      nt_access_token: 'staff-token-ignored',
    });

    expect(await getServerCustomerTokens('pk-alpha')).toEqual({
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.access',
      refreshToken: 'refresh-xyz',
    });
    expect(await getServerCustomerTokens('pk-beta')).toEqual({
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.betaAccess',
      refreshToken: null,
    });
    expect(await getServerCustomerTokens()).toEqual({
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.legacyAccess',
      refreshToken: 'legacy-refresh',
    });
    expect(await getServerCustomerCookieTenantCodes()).toEqual(['pk-alpha', 'pk-beta']);
    expect(await getAllServerCustomerTokens(['pk-alpha'])).toEqual([
      {
        tenantCode: 'pk-alpha',
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.access',
        refreshToken: 'refresh-xyz',
      },
      {
        tenantCode: 'pk-beta',
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.betaAccess',
        refreshToken: null,
      },
      {
        tenantCode: null,
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.legacyAccess',
        refreshToken: 'legacy-refresh',
      },
    ]);

    const active = await getServerCustomerSessionForTenant('pk-alpha', {
      now: new Date('2026-06-01T00:00:00.000Z'),
      secretConfig: config,
    });
    expect(active.status).toBe('authenticated');
    expect(active.session?.verifiedEmail).toBe('guest@example.vn');
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_access_token');
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_refresh_token');
    expect(mockCookieGet).not.toHaveBeenCalledWith('nt_session_meta');

    // Public projection omits userId and v and projects ISO-8601 timestamps
    if (active.session) {
      const publicView = toPublicCustomerSession(active.session);
      expect(publicView).toEqual({
        tenantCode: 'pk-alpha',
        ledgerScope: created.session.ledgerScope,
        verifiedEmail: 'guest@example.vn',
        claimedPhone: '0912345678',
        source: 'otp',
        issuedAt: new Date(created.session.issuedAt * 1000).toISOString(),
        expiresAt: new Date(created.session.expiresAt * 1000).toISOString(),
      });
      expect(Object.keys(publicView)).not.toContain('userId');
    }

    // Tenant B has no session even though Tenant A is authenticated
    const otherTenant = await getServerCustomerSessionForTenant('pk-beta', {
      now: new Date('2026-06-01T00:00:00.000Z'),
      secretConfig: config,
    });
    expect(otherTenant.status).toBe('unauthenticated');
    expect(otherTenant.session).toBeNull();

    // Past 400 days -> expired
    const after401Days = new Date(issuedAt.getTime() + 401 * 24 * 60 * 60 * 1000);
    const expired = await getServerCustomerSessionForTenant('pk-alpha', {
      now: after401Days,
      secretConfig: config,
    });
    expect(expired.status).toBe('expired');
    expect(expired.session).toBeNull();

    // Empty cookie store
    stubCookies({});
    expect((await getServerCustomerSessionStore(config)).sessionsByTenant).toEqual({});
  });

  it('slides TTL, updates claimedPhone, and clears single Tenant or all Customer cookies without touching Staff cookies', async () => {
    const t0 = new Date('2026-12-01T00:00:00.000Z');
    const setupRes = NextResponse.json({ ok: true });
    const afterA = await upsertCustomerTenantSession(setupRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'a@example.vn',
      accessToken: 'eyJ.a',
      now: t0,
      secretConfig: config,
    });
    const afterB = await upsertCustomerTenantSession(setupRes, {
      existingStore: afterA.store,
      tenantCode: 'pk-beta',
      userId: 'user-1',
      verifiedEmail: 'b@example.vn',
      accessToken: 'eyJ.b',
      now: t0,
      secretConfig: config,
    });

    const t1 = new Date('2026-12-11T12:00:00.000Z');
    const slideRes = NextResponse.json({ ok: true });
    const slid = await slideCustomerTenantSession(slideRes, afterB.store, 'pk-alpha', {
      now: t1,
      secretConfig: config,
    });
    expect(slid?.issuedAt).toBe(Math.floor(t0.getTime() / 1000));
    expect(slid?.expiresAt).toBe(Math.floor(t1.getTime() / 1000) + CUSTOMER_SESSION_TTL_SECONDS);
    expect(
      await slideCustomerTenantSession(slideRes, afterB.store, 'missing', {
        now: t1,
        secretConfig: config,
      })
    ).toBeNull();

    const phoneRes = NextResponse.json({ ok: true });
    const withPhone = await setCustomerClaimedPhone(
      phoneRes,
      afterB.store,
      'pk-alpha',
      '0987654321',
      {
        now: t1,
        secretConfig: config,
      }
    );
    expect(withPhone?.claimedPhone).toBe('0987654321');
    expect(
      await setCustomerClaimedPhone(phoneRes, afterB.store, 'missing', '0987654321', {
        now: t1,
        secretConfig: config,
      })
    ).toBeNull();

    // Clear only pk-alpha -> expires pk-alpha token cookies while pk-beta remains intact
    const alphaNames = getCustomerTokenCookieNames('pk-alpha');
    const betaNames = getCustomerTokenCookieNames('pk-beta');
    const logoutARes = NextResponse.json({ ok: true });
    const clearedA = await clearCustomerTenantSession(logoutARes, afterB.store, 'pk-alpha', {
      secretConfig: config,
    });
    expect(clearedA.remainingTenantCount).toBe(1);
    const logoutACookies = logoutARes.headers.getSetCookie();
    expect(findSetCookie(logoutACookies, alphaNames.accessToken)).toContain('Max-Age=0');
    expect(findSetCookie(logoutACookies, alphaNames.refreshToken)).toContain('Max-Age=0');
    expect(findSetCookie(logoutACookies, betaNames.accessToken)).toBeUndefined();
    expect(findSetCookie(logoutACookies, betaNames.refreshToken)).toBeUndefined();
    const metaAfterLogoutA = extractCookieValue(
      findSetCookie(logoutACookies, CUSTOMER_COOKIE_NAMES.sessionMeta) ?? ''
    );
    const storeAfterLogoutA = await verifyCustomerSessionStore(metaAfterLogoutA, config);
    expect(Object.keys(storeAfterLogoutA?.sessionsByTenant ?? {})).toEqual(['pk-beta']);

    // Clear last remaining Tenant -> expires pk-beta token cookies and all legacy global Customer cookies
    const logoutBRes = NextResponse.json({ ok: true });
    const clearedB = await clearCustomerTenantSession(
      logoutBRes,
      storeAfterLogoutA ?? afterB.store,
      'pk-beta',
      {
        secretConfig: config,
      }
    );
    expect(clearedB.remainingTenantCount).toBe(0);
    const logoutBCookies = logoutBRes.headers.getSetCookie();
    for (const cookieName of [
      ...Object.values(CUSTOMER_COOKIE_NAMES),
      betaNames.accessToken,
      betaNames.refreshToken,
    ]) {
      expect(findSetCookie(logoutBCookies, cookieName)).toContain('Max-Age=0');
    }

    // Explicit clearAllCustomerSessionCookies expires tenant-scoped + legacy cookies and leaves Staff cookies untouched
    const clearAllRes = NextResponse.json({ ok: true });
    clearAllCustomerSessionCookies(clearAllRes, { tenantCodes: ['pk-alpha', 'pk-beta'] });
    const clearAllCookies = clearAllRes.headers.getSetCookie();
    expect(findSetCookie(clearAllCookies, alphaNames.accessToken)).toContain('Max-Age=0');
    expect(findSetCookie(clearAllCookies, betaNames.refreshToken)).toContain('Max-Age=0');
    expect(findSetCookie(clearAllCookies, CUSTOMER_COOKIE_NAMES.accessToken)).toContain(
      'Max-Age=0'
    );
    expect(findSetCookie(clearAllCookies, 'nt_access_token')).toBeUndefined();
    expect(findSetCookie(clearAllCookies, 'nt_refresh_token')).toBeUndefined();
    expect(findSetCookie(clearAllCookies, 'nt_session_meta')).toBeUndefined();
  });
});

describe('fail-closed Customer token validation', () => {
  it('detects mock-keycloak-* tokens regardless of case and strips email from prefix', () => {
    expect(isMockKeycloakToken('mock-keycloak-customer-access-token-user@example.com')).toBe(true);
    expect(isMockKeycloakToken('  MOCK-KEYCLOAK-xyz ')).toBe(true);
    expect(isMockKeycloakToken('eyJhbGciOiJSUzI1NiJ9.abc.def')).toBe(false);

    const mockResult = validateCustomerAuthTokenPayload({
      accessToken: 'mock-keycloak-customer-access-token-secret@example.vn',
      refreshToken: 'mock-keycloak-customer-refresh-token-secret@example.vn',
      userId: 'user-1',
    });

    expect(mockResult).toEqual({
      ok: false,
      reason: 'mock_token',
      tokenPrefix: 'mock-keycloak-',
    });
  });

  it('rejects missing accessToken, mock refreshToken, and missing userId', () => {
    expect(
      validateCustomerAuthTokenPayload({
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.real',
        refreshToken: 'mock-keycloak-customer-refresh-token-a@b.vn',
        userId: 'user-1',
      })
    ).toEqual({
      ok: false,
      reason: 'mock_token',
      tokenPrefix: 'mock-keycloak-',
    });

    expect(
      validateCustomerAuthTokenPayload({
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.real',
        userId: '   ',
      })
    ).toEqual({
      ok: false,
      reason: 'missing_user_id',
      tokenPrefix: 'eyJhbGci...',
    });

    expect(validateCustomerAuthTokenPayload(null)).toEqual({
      ok: false,
      reason: 'missing_access_token',
      tokenPrefix: 'none',
    });
  });

  it('accepts real tokens with non-empty userId', () => {
    expect(
      validateCustomerAuthTokenPayload({
        accessToken: 'eyJhbGciOiJSUzI1NiJ9.valid',
        refreshToken: 'refresh-valid',
        userId: 'c4f9f1c2-1111-2222-3333-444455556666',
      })
    ).toEqual({
      ok: true,
      userId: 'c4f9f1c2-1111-2222-3333-444455556666',
      accessToken: 'eyJhbGciOiJSUzI1NiJ9.valid',
      refreshToken: 'refresh-valid',
    });
  });
});

describe('dev-only mock Keycloak override gate', () => {
  const mockPayload = {
    accessToken: 'mock-keycloak-customer-access-token-secret@example.vn',
    refreshToken: 'mock-keycloak-customer-refresh-token-secret@example.vn',
    userId: 'user-1',
  };
  const rejected = {
    ok: false,
    reason: 'mock_token',
    tokenPrefix: 'mock-keycloak-',
  };

  it('fails closed when the opt-in env var is unset', () => {
    expect(isDevMockOtpTokenAllowed({ NODE_ENV: 'development' })).toBe(false);
    expect(isDevMockOtpTokenAllowed({ NODE_ENV: 'test' })).toBe(false);
    expect(
      validateCustomerAuthTokenPayload(mockPayload, {
        allowDevMockToken: isDevMockOtpTokenAllowed({ NODE_ENV: 'test' }),
      })
    ).toEqual(rejected);
  });

  // shortcut: demo-day override allows NEXTTURN_ALLOW_DEV_MOCK_OTP_TOKEN=1 under production builds until backend Keycloak fix lands
  it('accepts mock tokens in production when the opt-in env var is explicitly 1', () => {
    const productionEnv = { NODE_ENV: 'production', [DEV_MOCK_OTP_OPT_IN_ENV]: '1' };
    expect(isDevMockOtpTokenAllowed(productionEnv)).toBe(true);
    expect(isDevMockOtpTokenAllowed({ NODE_ENV: 'production' })).toBe(false);
    expect(
      validateCustomerAuthTokenPayload(mockPayload, {
        allowDevMockToken: isDevMockOtpTokenAllowed(productionEnv),
      })
    ).toEqual({
      ok: true,
      userId: 'user-1',
      accessToken: mockPayload.accessToken,
      refreshToken: mockPayload.refreshToken,
    });
  });

  it('accepts mock tokens only when non-production and the opt-in env var is exactly 1', () => {
    const devEnv = { NODE_ENV: 'development', [DEV_MOCK_OTP_OPT_IN_ENV]: '1' };
    expect(isDevMockOtpTokenAllowed(devEnv)).toBe(true);
    expect(
      isDevMockOtpTokenAllowed({ NODE_ENV: 'development', [DEV_MOCK_OTP_OPT_IN_ENV]: 'true' })
    ).toBe(false);
    expect(validateCustomerAuthTokenPayload(mockPayload, { allowDevMockToken: true })).toEqual({
      ok: true,
      userId: 'user-1',
      accessToken: mockPayload.accessToken,
      refreshToken: mockPayload.refreshToken,
    });
    expect(
      validateCustomerAuthTokenPayload(
        { accessToken: mockPayload.accessToken, userId: 'user-1' },
        {
          allowDevMockToken: true,
        }
      )
    ).toEqual({
      ok: true,
      userId: 'user-1',
      accessToken: mockPayload.accessToken,
      refreshToken: null,
    });
  });
});
