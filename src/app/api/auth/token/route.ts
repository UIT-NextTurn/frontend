import { tokenExchangeRequestSchema } from '@/features/auth/auth-session.schema';
import { getPostLoginNextCookie } from '@/lib/auth/session-cookies';
import { proxyAuthTokenExchange } from '@/lib/bff/auth-token-proxy';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';

function isValidCallbackRedirectUri(redirectUri: string, request: Request): boolean {
  if (!isSafeHttpUrl(redirectUri)) {
    return false;
  }

  const parsedRedirectUri = new URL(redirectUri);
  return (
    parsedRedirectUri.pathname === '/auth/callback' &&
    parsedRedirectUri.origin === resolveRequestOrigin(request)
  );
}

export async function POST(request: Request) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.');
  }

  const parsedInput = tokenExchangeRequestSchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const fieldError = parsedInput.error.issues[0]?.message ?? 'Thiếu mã xác thực.';
    return buildBffErrorResponse(400, 'SYS_002', fieldError);
  }

  if (
    parsedInput.data.redirectUri &&
    !isValidCallbackRedirectUri(parsedInput.data.redirectUri, request)
  ) {
    return buildBffErrorResponse(400, 'SYS_002', 'Đường dẫn chuyển hướng không hợp lệ.');
  }

  const savedNextPath = await getPostLoginNextCookie();

  return proxyAuthTokenExchange({
    endpointPath: '/api/v1/auth/token',
    requestBody: {
      code: parsedInput.data.code,
      ...(parsedInput.data.redirectUri ? { redirectUri: parsedInput.data.redirectUri } : {}),
    },
    clearCookiesPolicy: 'always',
    savedNextPath,
    clearPostLoginNext: true,
  });
}
