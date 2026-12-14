import 'server-only';

function firstHeaderToken(value: string | null): string | null {
  const token = value?.split(',')[0]?.trim();
  return token ? token : null;
}

function parseForwardedProtocol(value: string | null): 'http' | 'https' | null {
  const proto = firstHeaderToken(value)?.toLowerCase();
  return proto === 'http' || proto === 'https' ? proto : null;
}

function isLocalhostHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized.startsWith('localhost:') ||
    normalized === '127.0.0.1' ||
    normalized.startsWith('127.0.0.1:') ||
    normalized === '[::1]' ||
    normalized.startsWith('[::1]:')
  );
}

function tryBuildOrigin(protocol: 'http' | 'https', host: string): string | null {
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the browser-visible origin from Next.js request headers, honouring
 * `x-forwarded-host` and `x-forwarded-proto` before falling back to `host`.
 */
export function resolveExpectedOriginFromHeaders(headerList: Pick<Headers, 'get'>): string | null {
  const forwardedHost = firstHeaderToken(headerList.get('x-forwarded-host'));
  const host = forwardedHost ?? firstHeaderToken(headerList.get('host'));
  if (!host) {
    return null;
  }

  const forwardedProto = parseForwardedProtocol(headerList.get('x-forwarded-proto'));
  const protocol = forwardedProto ?? (isLocalhostHost(host) ? 'http' : 'https');

  return tryBuildOrigin(protocol, host);
}

/**
 * Resolves the browser-visible origin, honouring the reverse proxy's forwarded
 * host and protocol so a same-origin check matches the page the browser loaded.
 */
export function resolveExpectedOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = firstHeaderToken(request.headers.get('x-forwarded-host'));
  if (!forwardedHost) {
    return requestUrl.origin;
  }

  const forwardedProto = parseForwardedProtocol(request.headers.get('x-forwarded-proto'));
  const fallbackProto = requestUrl.protocol.replace(/:$/, '');
  const protocol =
    forwardedProto ??
    (fallbackProto === 'http' || fallbackProto === 'https' ? fallbackProto : 'https');

  return tryBuildOrigin(protocol, forwardedHost) ?? requestUrl.origin;
}
