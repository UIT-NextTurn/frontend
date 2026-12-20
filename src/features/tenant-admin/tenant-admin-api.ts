const DEFAULT_ERROR_MESSAGE = 'Không thể hoàn tất thao tác. Vui lòng thử lại.';

/**
 * Standardized error thrown by Tenant Administrator BFF fetch helpers when a
 * `/api/tenant/*` response returns a non-2xx status code.
 */
export class TenantAdminApiError extends Error {
  readonly status: number;
  readonly errorCode?: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    options: { errorCode?: string; fieldErrors?: Record<string, string> } = {}
  ) {
    super(message);
    this.name = 'TenantAdminApiError';
    this.status = status;
    this.errorCode = options.errorCode;
    this.fieldErrors = options.fieldErrors;
  }
}

/**
 * Parses a JSON envelope returned by a `/api/tenant/*` BFF Route Handler,
 * throwing `TenantAdminApiError` on non-OK HTTP responses.
 */
export async function parseTenantAdminResponse<T>(
  response: Response,
  fallbackMessage: string = DEFAULT_ERROR_MESSAGE
): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const err = (payload ?? {}) as {
      errorCode?: string;
      message?: string;
      data?: Record<string, string>;
    };
    throw new TenantAdminApiError(err.message ?? fallbackMessage, response.status, {
      errorCode: err.errorCode,
      fieldErrors: err.data,
    });
  }

  return (payload as { data: T }).data;
}

/**
 * Fetches a `/api/tenant/*` BFF endpoint with `cache: 'no-store'` and parses
 * its JSON envelope via `parseTenantAdminResponse`.
 */
export async function fetchTenantAdminJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackMessage?: string
): Promise<T> {
  const response = await fetch(input, {
    cache: 'no-store',
    ...init,
  });
  return parseTenantAdminResponse<T>(response, fallbackMessage);
}
