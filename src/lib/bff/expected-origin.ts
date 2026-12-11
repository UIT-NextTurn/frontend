import 'server-only';

/**
 * Resolves the browser-visible origin, honouring the reverse proxy's forwarded
 * host and protocol so a same-origin check matches the page the browser loaded.
 */
export function resolveExpectedOrigin(request: Request): string {
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (!forwardedHost) {
    return requestUrl.origin;
  }

  const rawProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const protocol =
    rawProto === 'http' || rawProto === 'https' ? rawProto : requestUrl.protocol.replace(/:$/, '');

  try {
    return new URL(`${protocol}://${forwardedHost}`).origin;
  } catch {
    return requestUrl.origin;
  }
}
