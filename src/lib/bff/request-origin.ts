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
    const parsed = new URL(`${protocol}://${host}`);
    if (
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash ||
      parsed.origin === 'null'
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Resolves the browser-visible origin from request headers, honouring
 * `x-forwarded-host` and `x-forwarded-proto` independently before falling back
 * to `host`.
 */
export function resolveOriginFromHeaders(headerList: Pick<Headers, 'get'>): string | null {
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
 * Resolves the browser-visible origin for a request, honouring forwarded
 * protocol and host headers independently (`x-forwarded-host` -> `host` ->
 * request URL host; `x-forwarded-proto` -> request URL protocol) so same-origin
 * checks work behind reverse proxies that omit `x-forwarded-host`.
 */
export function resolveRequestOrigin(request: Pick<Request, 'url' | 'headers'>): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = firstHeaderToken(request.headers.get('x-forwarded-host'));
  const hostHeader = firstHeaderToken(request.headers.get('host'));
  const host = forwardedHost ?? hostHeader ?? requestUrl.host;

  const forwardedProto = parseForwardedProtocol(request.headers.get('x-forwarded-proto'));
  const fallbackProto = requestUrl.protocol.replace(/:$/, '');
  const protocol =
    forwardedProto ??
    (fallbackProto === 'http' || fallbackProto === 'https' ? fallbackProto : 'https');

  return tryBuildOrigin(protocol, host) ?? requestUrl.origin;
}
