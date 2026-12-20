import { expect, test } from '@playwright/test';

/**
 * Skip-guarded local-origin smoke for the native SSE surfaces.
 *
 * The Lobby test verifies the two acceptance signals from ADR-0002 that a
 * buffering proxy would break: the `INITIAL_DISPLAY` frame must arrive in under
 * one second, and a `:heartbeat` comment must arrive in under 25 seconds.
 *
 * The Tenant Dashboard test runs only when a staff access token is supplied. It
 * exercises the BFF `POST /api/dashboard/overview/bootstrap` with staff session
 * cookies, checks that the browser receives a `204 no-store` and the
 * `nt_stream_session` cookie (never a `streamToken`), then opens the
 * authenticated stream with `withCredentials`-equivalent cookie headers.
 *
 * When the local origin or its backend is offline the tests skip explicitly
 * instead of failing.
 */

const LOCAL_ORIGIN = process.env.NEXTTURN_LOCAL_ORIGIN ?? 'http://127.0.0.1:8090';
const TENANT_CODE = process.env.NEXTTURN_SMOKE_TENANT_CODE ?? 'shop-b';
const TICKET_CODE = process.env.NEXTTURN_SMOKE_TICKET_CODE?.trim() ?? '';
const STAFF_ACCESS_TOKEN = process.env.NEXTTURN_SMOKE_STAFF_ACCESS_TOKEN?.trim() ?? '';
const STAFF_TENANT_CODE = process.env.NEXTTURN_SMOKE_STAFF_TENANT_CODE ?? TENANT_CODE;
const STAFF_PRIMARY_ROLE = process.env.NEXTTURN_SMOKE_STAFF_ROLE ?? 'TENANT_ADMIN';

const HEALTH_TIMEOUT_MS = 3_000;
const STREAM_TIMEOUT_MS = 30_000;
const INITIAL_DISPLAY_BUDGET_MS = 1_000;
const INITIAL_SNAPSHOT_BUDGET_MS = 5_000;
const HEARTBEAT_BUDGET_MS = 25_000;

async function isLocalOriginReachable(origin: string): Promise<boolean> {
  try {
    const response = await fetch(new URL('/api/v1/health', origin), {
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return response.ok;
  } catch {
    return false;
  }
}

test('Lobby Display delivers INITIAL_DISPLAY in under 1 s and :heartbeat in under 25 s', async () => {
  const reachable = await isLocalOriginReachable(LOCAL_ORIGIN);
  test.skip(
    !reachable,
    `Local origin ${LOCAL_ORIGIN} is offline. Start the backend, run "pnpm build && pnpm start", then "caddy run --config caddy/local.Caddyfile".`
  );

  const streamUrl = new URL('/api/v1/public/queue/display/stream', LOCAL_ORIGIN);
  streamUrl.searchParams.set('tenantCode', TENANT_CODE);

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);

  try {
    const response = await fetch(streamUrl, {
      headers: { accept: 'text/event-stream' },
      signal: controller.signal,
    });

    expect(
      response.status,
      `Lobby stream returned ${response.status} for tenant ${TENANT_CODE}`
    ).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(
      response.headers.get('content-encoding'),
      'Caddy must exclude the Lobby stream from response compression'
    ).toBeNull();

    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Lobby stream response has no readable body.');
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let initialDisplayMs: number | undefined;
    let heartbeatMs: number | undefined;

    try {
      while (initialDisplayMs === undefined || heartbeatMs === undefined) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }

        const elapsedMs = Date.now() - startedAt;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.replace(/\r$/, '');
          const separatorIndex = line.indexOf(':');
          const field = separatorIndex === -1 ? line : line.slice(0, separatorIndex);
          const value =
            separatorIndex === -1 ? '' : line.slice(separatorIndex + 1).replace(/^ /, '');

          if (initialDisplayMs === undefined && field === 'event' && value === 'INITIAL_DISPLAY') {
            initialDisplayMs = elapsedMs;
          }
          if (heartbeatMs === undefined && field === '' && value.startsWith('heartbeat')) {
            heartbeatMs = elapsedMs;
          }
        }
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    if (initialDisplayMs === undefined) {
      throw new Error('Lobby stream closed before emitting INITIAL_DISPLAY.');
    }
    expect(initialDisplayMs).toBeLessThan(INITIAL_DISPLAY_BUDGET_MS);

    if (heartbeatMs === undefined) {
      throw new Error('Lobby stream closed before emitting a :heartbeat comment.');
    }
    expect(heartbeatMs).toBeLessThan(HEARTBEAT_BUDGET_MS);
  } finally {
    clearTimeout(timeout);
  }
});

test('Public Queue Ticket delivers INITIAL_SNAPSHOT and :heartbeat in under 25 s', async () => {
  test.skip(
    TICKET_CODE.length === 0,
    'Set NEXTTURN_SMOKE_TICKET_CODE (plus optional NEXTTURN_SMOKE_TENANT_CODE) to verify the Public Queue Ticket SSE stream through local Caddy.'
  );

  const reachable = await isLocalOriginReachable(LOCAL_ORIGIN);
  test.skip(
    !reachable,
    `Local origin ${LOCAL_ORIGIN} is offline. Start the backend, run "pnpm build && pnpm start", then "caddy run --config caddy/local.Caddyfile".`
  );

  const streamUrl = new URL(
    `/api/v1/public/tickets/${encodeURIComponent(TICKET_CODE)}/stream`,
    LOCAL_ORIGIN
  );
  streamUrl.searchParams.set('tenantCode', TENANT_CODE);

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);

  try {
    const response = await fetch(streamUrl, {
      headers: { accept: 'text/event-stream' },
      signal: controller.signal,
    });

    expect(
      response.status,
      `Public Queue Ticket stream returned ${response.status} for ticket ${TICKET_CODE} and tenant ${TENANT_CODE}`
    ).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(
      response.headers.get('content-encoding'),
      'Caddy must exclude the Public Queue Ticket stream from response compression'
    ).toBeNull();

    const signals = await readSseSignals(response, 'INITIAL_SNAPSHOT', startedAt);

    if (signals.eventMs === undefined) {
      throw new Error('Public Queue Ticket stream closed before emitting INITIAL_SNAPSHOT.');
    }
    expect(signals.eventMs).toBeLessThan(INITIAL_SNAPSHOT_BUDGET_MS);

    if (signals.heartbeatMs === undefined) {
      throw new Error('Public Queue Ticket stream closed before emitting a :heartbeat comment.');
    }
    expect(signals.heartbeatMs).toBeLessThan(HEARTBEAT_BUDGET_MS);
  } finally {
    clearTimeout(timeout);
  }
});

/**
 * Builds the httpOnly staff session cookie pair the BFF route reads. The access
 * token is supplied out-of-band; the session metadata mirrors what
 * `POST /api/auth/token` would have written after a real OIDC exchange.
 */
function buildStaffSessionMeta(): string {
  return encodeURIComponent(
    JSON.stringify({
      userId: process.env.NEXTTURN_SMOKE_STAFF_USER_ID ?? 'smoke-staff',
      email: process.env.NEXTTURN_SMOKE_STAFF_EMAIL ?? 'smoke-staff@example.com',
      fullName: process.env.NEXTTURN_SMOKE_STAFF_FULL_NAME ?? 'Smoke Staff',
      primaryRole: STAFF_PRIMARY_ROLE,
      roles: [STAFF_PRIMARY_ROLE],
      tenantCode: STAFF_TENANT_CODE,
    })
  );
}

function buildStaffSessionCookie(): string {
  return `nt_access_token=${STAFF_ACCESS_TOKEN}; nt_session_meta=${buildStaffSessionMeta()}`;
}

function readStreamTokenFromPayload(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return null;
  }
  const data = (payload as Record<string, unknown>).data;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return null;
  }
  const token = (data as Record<string, unknown>).streamToken;
  return typeof token === 'string' && token.trim().length > 0 ? token : null;
}

function readSetCookies(headers: Headers): string[] {
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }

  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

interface SseSignals {
  eventMs?: number;
  heartbeatMs?: number;
}

/**
 * Reads a text/event-stream response until both the named event and a
 * `:heartbeat` comment have arrived, or the stream ends.
 */
async function readSseSignals(
  response: Response,
  eventName: string,
  startedAt: number
): Promise<SseSignals> {
  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('SSE response has no readable body.');
  }

  const decoder = new TextDecoder();
  const signals: SseSignals = {};
  let buffer = '';

  try {
    while (signals.eventMs === undefined || signals.heartbeatMs === undefined) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      const elapsedMs = Date.now() - startedAt;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.replace(/\r$/, '');
        const separatorIndex = line.indexOf(':');
        const field = separatorIndex === -1 ? line : line.slice(0, separatorIndex);
        const value = separatorIndex === -1 ? '' : line.slice(separatorIndex + 1).replace(/^ /, '');

        if (signals.eventMs === undefined && field === 'event' && value === eventName) {
          signals.eventMs = elapsedMs;
        }
        if (signals.heartbeatMs === undefined && field === '' && value.startsWith('heartbeat')) {
          signals.heartbeatMs = elapsedMs;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  return signals;
}

test('Tenant Dashboard bootstrap forwards the stream cookie and the stream emits INITIAL_SNAPSHOT', async () => {
  test.skip(
    STAFF_ACCESS_TOKEN.length === 0,
    'Set NEXTTURN_SMOKE_STAFF_ACCESS_TOKEN (plus optional NEXTTURN_SMOKE_STAFF_TENANT_CODE) to verify the Tenant Dashboard bootstrap. The backend CORS origin allowlist must include NEXTTURN_LOCAL_ORIGIN.'
  );

  const reachable = await isLocalOriginReachable(LOCAL_ORIGIN);
  test.skip(
    !reachable,
    `Local origin ${LOCAL_ORIGIN} is offline. Start the backend, run "pnpm build && pnpm start", then "caddy run --config caddy/local.Caddyfile".`
  );

  const origin = new URL(LOCAL_ORIGIN).origin;
  const bootstrapResponse = await fetch(
    new URL('/api/dashboard/overview/bootstrap', LOCAL_ORIGIN),
    {
      method: 'POST',
      headers: {
        accept: 'application/json',
        cookie: buildStaffSessionCookie(),
        origin,
      },
    }
  );

  expect(
    bootstrapResponse.status,
    `Tenant Dashboard bootstrap returned ${bootstrapResponse.status}`
  ).toBe(204);
  expect(bootstrapResponse.headers.get('cache-control')).toContain('no-store');

  const bootstrapHeaders = Array.from(bootstrapResponse.headers.entries())
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n');
  expect(bootstrapHeaders).not.toContain('streamToken');
  expect(await bootstrapResponse.text()).toBe('');

  const sessionCookie = readSetCookies(bootstrapResponse.headers).find((cookie) =>
    cookie.startsWith('nt_stream_session=')
  );
  expect(
    sessionCookie,
    'Bootstrap must return the backend nt_stream_session Set-Cookie header'
  ).toBeDefined();
  expect(sessionCookie).toMatch(/;\s*HttpOnly\b/i);
  expect(sessionCookie).toMatch(/;\s*SameSite=Lax\b/i);

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), STREAM_TIMEOUT_MS);

  try {
    const streamResponse = await fetch(new URL('/api/v1/dashboard/overview/stream', LOCAL_ORIGIN), {
      headers: {
        accept: 'text/event-stream',
        cookie: sessionCookie?.split(';')[0] ?? '',
        origin,
      },
      signal: controller.signal,
    });

    expect(
      streamResponse.status,
      `Tenant Dashboard stream returned ${streamResponse.status} for tenant ${STAFF_TENANT_CODE}`
    ).toBe(200);
    expect(streamResponse.headers.get('content-type')).toContain('text/event-stream');
    expect(
      streamResponse.headers.get('content-encoding'),
      'Caddy must exclude the Tenant Dashboard stream from response compression'
    ).toBeNull();

    const signals = await readSseSignals(streamResponse, 'INITIAL_SNAPSHOT', startedAt);

    if (signals.eventMs === undefined) {
      throw new Error('Tenant Dashboard stream closed before emitting INITIAL_SNAPSHOT.');
    }
    expect(signals.eventMs).toBeLessThan(INITIAL_SNAPSHOT_BUDGET_MS);

    if (signals.heartbeatMs === undefined) {
      throw new Error('Tenant Dashboard stream closed before emitting a :heartbeat comment.');
    }
    expect(signals.heartbeatMs).toBeLessThan(HEARTBEAT_BUDGET_MS);
  } finally {
    clearTimeout(timeout);
  }
});

test('Tenant Dashboard stream-session accepts a JSON-body streamToken over same-origin HTTP and sets SameSite=Lax nt_stream_session', async () => {
  test.skip(
    STAFF_ACCESS_TOKEN.length === 0,
    'Set NEXTTURN_SMOKE_STAFF_ACCESS_TOKEN (plus optional NEXTTURN_SMOKE_STAFF_TENANT_CODE) to verify the Tenant Dashboard bootstrap. The backend CORS origin allowlist must include NEXTTURN_LOCAL_ORIGIN.'
  );

  const reachable = await isLocalOriginReachable(LOCAL_ORIGIN);
  test.skip(
    !reachable,
    `Local origin ${LOCAL_ORIGIN} is offline. Start the backend, run "pnpm build && pnpm start", then "caddy run --config caddy/local.Caddyfile".`
  );

  const origin = new URL(LOCAL_ORIGIN).origin;
  const tokenResponse = await fetch(
    new URL('/api/v1/dashboard/overview/stream-token', LOCAL_ORIGIN),
    {
      method: 'POST',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${STAFF_ACCESS_TOKEN}`,
        'x-tenant-code': STAFF_TENANT_CODE,
        origin,
      },
    }
  );
  const tokenText = await tokenResponse.text();
  expect(
    tokenResponse.status,
    `Stream token request returned ${tokenResponse.status}: ${tokenText}`
  ).toBe(200);

  let tokenPayload: unknown;
  try {
    tokenPayload = JSON.parse(tokenText);
  } catch {
    throw new Error('Stream token response was not valid JSON.');
  }
  const streamToken = readStreamTokenFromPayload(tokenPayload);
  expect(streamToken, 'Stream token response must include data.streamToken').toBeTruthy();
  if (!streamToken) {
    throw new Error('Stream token was not present.');
  }

  const sessionResponse = await fetch(
    new URL('/api/v1/dashboard/overview/stream-session', LOCAL_ORIGIN),
    {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        origin,
        'sec-fetch-site': 'same-origin',
      },
      body: JSON.stringify({ streamToken }),
    }
  );
  expect(
    sessionResponse.status,
    `JSON-body stream-session exchange returned ${sessionResponse.status}`
  ).toBe(204);
  expect(sessionResponse.headers.get('cache-control')).toContain('no-store');

  const sessionHeaders = Array.from(sessionResponse.headers.entries())
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n');
  expect(sessionHeaders).not.toContain('streamToken');
  expect(await sessionResponse.text()).toBe('');

  const sessionCookie = readSetCookies(sessionResponse.headers).find((cookie) =>
    cookie.startsWith('nt_stream_session=')
  );
  expect(
    sessionCookie,
    'JSON-body stream-session must issue the nt_stream_session cookie'
  ).toBeDefined();
  expect(sessionCookie).toMatch(/;\s*HttpOnly\b/i);
  expect(sessionCookie).toMatch(/;\s*SameSite=Lax\b/i);

  if (sessionCookie) {
    await fetch(new URL('/api/v1/dashboard/overview/stream-session', LOCAL_ORIGIN), {
      method: 'DELETE',
      headers: {
        accept: 'application/json',
        cookie: sessionCookie.split(';')[0] ?? '',
        origin,
      },
    }).catch(() => undefined);
  }
});

test('Tenant Dashboard browser bootstrap never exposes streamToken and stores SameSite=Lax nt_stream_session', async ({
  page,
  context,
}) => {
  test.skip(
    STAFF_ACCESS_TOKEN.length === 0,
    'Set NEXTTURN_SMOKE_STAFF_ACCESS_TOKEN (plus optional NEXTTURN_SMOKE_STAFF_TENANT_CODE) to verify the Tenant Dashboard bootstrap. The backend CORS origin allowlist must include NEXTTURN_LOCAL_ORIGIN.'
  );

  const reachable = await isLocalOriginReachable(LOCAL_ORIGIN);
  test.skip(
    !reachable,
    `Local origin ${LOCAL_ORIGIN} is offline. Start the backend, run "pnpm build && pnpm start", then "caddy run --config caddy/local.Caddyfile".`
  );

  const origin = new URL(LOCAL_ORIGIN).origin;
  await context.addCookies([
    {
      name: 'nt_access_token',
      value: STAFF_ACCESS_TOKEN,
      url: origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
    {
      name: 'nt_session_meta',
      value: buildStaffSessionMeta(),
      url: origin,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);

  await page.route(`${origin}/__acceptance__`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><html><body></body></html>',
    });
  });
  await page.goto(`${origin}/__acceptance__`);

  const result = await page.evaluate(async () => {
    const response = await fetch('/api/dashboard/overview/bootstrap', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    const body = await response.text();
    const headers = Array.from(response.headers.entries());
    return {
      status: response.status,
      body,
      headers,
      documentCookie: document.cookie,
    };
  });

  expect(result.status, `Browser bootstrap returned ${result.status}`).toBe(204);
  expect(result.body).toBe('');
  const serializedHeaders = result.headers.map(([name, value]) => `${name}: ${value}`).join('\n');
  expect(serializedHeaders).not.toContain('streamToken');
  expect(result.body).not.toContain('streamToken');
  expect(result.documentCookie).not.toContain('streamToken');
  expect(result.documentCookie).not.toContain('nt_stream_session');

  const cookies = await context.cookies(origin);
  const streamCookie = cookies.find((cookie) => cookie.name === 'nt_stream_session');
  expect(
    streamCookie,
    'Browser bootstrap must store the nt_stream_session cookie from the BFF 204 response'
  ).toBeDefined();
  expect(streamCookie?.httpOnly).toBe(true);
  expect(streamCookie?.sameSite).toBe('Lax');
});
