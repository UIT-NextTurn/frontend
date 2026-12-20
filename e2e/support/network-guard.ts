import type { BrowserContext } from '@playwright/test';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const NON_LOOPBACK_HTTP_PATTERN =
  /^https?:\/\/(?!127\.0\.0\.1(?::|\/|$)|localhost(?::|\/|$)|\[::1\](?::|\/|$))/i;

export interface LoopbackNetworkGuard {
  getExternalRequests: () => string[];
  assertNoExternalRequests: () => void;
}

/**
 * Blocks and records any non-loopback HTTP(S) request outside explicitly mocked
 * synthetic test origins so CI E2E suites guarantee zero outbound internet traffic
 * without adding CDP interception overhead to loopback requests or SSE streams.
 */
export async function installLoopbackNetworkGuard(
  context: BrowserContext,
  allowedSyntheticOrigins: readonly string[] = []
): Promise<LoopbackNetworkGuard> {
  const allowedOriginSet = new Set(allowedSyntheticOrigins);
  const externalRequests: string[] = [];

  await context.route(NON_LOOPBACK_HTTP_PATTERN, async (route) => {
    const rawUrl = route.request().url();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      await route.fallback();
      return;
    }

    if (LOOPBACK_HOSTS.has(parsed.hostname) || allowedOriginSet.has(parsed.origin)) {
      await route.fallback();
      return;
    }

    externalRequests.push(rawUrl);
    await route.abort('blockedbyclient');
  });

  context.on('request', (request) => {
    const rawUrl = request.url();
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return;
    }
    if (!LOOPBACK_HOSTS.has(parsed.hostname) && !allowedOriginSet.has(parsed.origin)) {
      if (!externalRequests.includes(rawUrl)) {
        externalRequests.push(rawUrl);
      }
    }
  });

  return {
    getExternalRequests: () => [...externalRequests],
    assertNoExternalRequests: () => {
      if (externalRequests.length > 0) {
        throw new Error(
          `Detected unexpected outbound non-loopback network requests:\n${externalRequests.join('\n')}`
        );
      }
    },
  };
}
