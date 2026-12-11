import { expect, test } from '@playwright/test';

/**
 * Skip-guarded local-origin smoke for the Lobby Display SSE stream.
 *
 * It verifies the two acceptance signals from ADR-0002 that a buffering proxy
 * would break: the `INITIAL_DISPLAY` frame must arrive in under one second, and
 * a `:heartbeat` comment must arrive in under 25 seconds. When the local origin
 * or its backend is offline the test skips explicitly instead of failing.
 */

const LOCAL_ORIGIN = process.env.NEXTTURN_LOCAL_ORIGIN ?? 'http://127.0.0.1:8090';
const TENANT_CODE = process.env.NEXTTURN_SMOKE_TENANT_CODE ?? 'shop-b';

const HEALTH_TIMEOUT_MS = 3_000;
const STREAM_TIMEOUT_MS = 30_000;
const INITIAL_DISPLAY_BUDGET_MS = 1_000;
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
