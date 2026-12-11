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

/**
 * Builds the httpOnly staff session cookie pair the BFF route reads. The access
 * token is supplied out-of-band; the session metadata mirrors what
 * `POST /api/auth/token` would have written after a real OIDC exchange.
 */
function buildStaffSessionCookie(): string {
  const sessionMeta = encodeURIComponent(
    JSON.stringify({
      userId: process.env.NEXTTURN_SMOKE_STAFF_USER_ID ?? 'smoke-staff',
      email: process.env.NEXTTURN_SMOKE_STAFF_EMAIL ?? 'smoke-staff@example.com',
      fullName: process.env.NEXTTURN_SMOKE_STAFF_FULL_NAME ?? 'Smoke Staff',
      primaryRole: STAFF_PRIMARY_ROLE,
      roles: [STAFF_PRIMARY_ROLE],
      tenantCode: STAFF_TENANT_CODE,
    })
  );

  return `nt_access_token=${STAFF_ACCESS_TOKEN}; nt_session_meta=${sessionMeta}`;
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
