import 'server-only';

import type { NextResponse } from 'next/server';
import type { z } from 'zod';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { clearServerSessionCookies } from '@/lib/auth/session-cookies';
import {
  refreshBffSessionAfterUnauthorized,
  type RefreshServerSessionSuccess,
  resolveBffSessionCookies,
} from '@/lib/bff/auth-token-proxy';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv, ServerEnvError } from '@/lib/env';

export interface PortalSessionFailure {
  ok: false;
  response: NextResponse;
}

export interface PortalTenantSessionSuccess {
  ok: true;
  accessToken: string;
  tenantCode: string;
  session: AuthUserSummary;
}

export interface PortalBackendSessionSuccess {
  ok: true;
  accessToken: string;
  session: AuthUserSummary;
  backendUrl: string;
}

export interface PortalSessionSuccess {
  ok: true;
  accessToken: string;
  session: AuthUserSummary;
  tenantCode?: string;
  backendUrl?: string;
}

export type PortalSessionResult = PortalSessionSuccess | PortalSessionFailure;

export interface RequirePortalSessionOptions {
  request?: Request;
  requireCsrf?: boolean;
  allowedRoles: ReadonlySet<string>;
  requireTenantCode?: boolean;
  forbiddenMessage: string;
  resolveBackendUrl?: {
    configErrorMessage: string;
  };
}

/**
 * Enforces an authenticated portal session for BFF Route Handlers across
 * Counter Staff, Tenant Administrator, and Platform Administrator portals.
 * Supports optional same-origin CSRF enforcement, role allow-lists, server-side
 * `session.tenantCode` verification, and optional eager `backendUrl` resolution.
 */
export async function requirePortalSession(
  options: RequirePortalSessionOptions & {
    requireTenantCode: true;
    resolveBackendUrl?: undefined;
  }
): Promise<PortalTenantSessionSuccess | PortalSessionFailure>;
export async function requirePortalSession(
  options: RequirePortalSessionOptions & {
    requireTenantCode?: false;
    resolveBackendUrl: { configErrorMessage: string };
  }
): Promise<PortalBackendSessionSuccess | PortalSessionFailure>;
export async function requirePortalSession(
  options: RequirePortalSessionOptions
): Promise<PortalSessionResult>;
export async function requirePortalSession(
  options: RequirePortalSessionOptions
): Promise<PortalSessionResult> {
  if (options.requireCsrf && options.request) {
    const csrfFailure = enforceCsrfProtection(options.request);
    if (csrfFailure) {
      return { ok: false, response: csrfFailure };
    }
  }

  const resolved = await resolveBffSessionCookies();
  if (!resolved.ok) {
    return resolved;
  }

  const { accessToken, session } = resolved;
  if (!options.allowedRoles.has(session.primaryRole)) {
    return {
      ok: false,
      response: buildBffErrorResponse(403, 'SYS_009', options.forbiddenMessage),
    };
  }

  if (options.requireTenantCode && !session.tenantCode) {
    return {
      ok: false,
      response: buildBffErrorResponse(403, 'SYS_009', options.forbiddenMessage),
    };
  }

  let backendUrl: string | undefined;
  if (options.resolveBackendUrl) {
    try {
      backendUrl = getServerEnv().backendUrl;
    } catch {
      return {
        ok: false,
        response: buildBffErrorResponse(
          503,
          'SYS_001',
          options.resolveBackendUrl.configErrorMessage
        ),
      };
    }
  }

  const result: PortalSessionSuccess = {
    ok: true,
    accessToken,
    session,
  };

  if (options.requireTenantCode && session.tenantCode) {
    result.tenantCode = session.tenantCode;
  }

  if (backendUrl !== undefined) {
    result.backendUrl = backendUrl;
  }

  return result;
}

/**
 * Resolves `backendUrl` lazily from server environment variables.
 * Returns `null` when `ServerEnvError` is thrown and rethrows unexpected errors.
 */
export function resolveLazyBackendUrl(): string | null {
  try {
    return getServerEnv().backendUrl;
  } catch (error) {
    if (error instanceof ServerEnvError) {
      return null;
    }
    throw error;
  }
}

/**
 * Builds an upstream backend URL from `backendUrl`, `path`, and optional query
 * parameters (`Record<string, string | undefined>` or `URLSearchParams`),
 * omitting empty or undefined query values.
 */
export function buildUpstreamUrl(
  backendUrl: string,
  path: string,
  query?: Record<string, string | undefined> | URLSearchParams
): string {
  const url = new URL(`${backendUrl}${path}`);

  if (query instanceof URLSearchParams) {
    query.forEach((value, key) => {
      if (value !== '') {
        url.searchParams.set(key, value);
      }
    });
  } else if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    }
  }

  return url.toString();
}

export interface UnauthorizedRetryResultShape {
  ok: boolean;
  status: number;
  networkError?: boolean;
}

export interface ExecuteWithUnauthorizedRetryOptions<TResult extends UnauthorizedRetryResultShape> {
  initialAccessToken: string;
  executeInitial: () => Promise<TResult>;
  isAuthorizedSession: (session: AuthUserSummary) => boolean;
  executeRetry: (refreshed: RefreshServerSessionSuccess) => Promise<TResult>;
}

/**
 * Executes an authenticated upstream request and, on a non-network HTTP 401
 * response, attempts a single session refresh via
 * `refreshBffSessionAfterUnauthorized`. Retries once when the refreshed
 * session satisfies the portal's authorization predicate.
 */
export async function executeWithUnauthorizedRetry<TResult extends UnauthorizedRetryResultShape>(
  options: ExecuteWithUnauthorizedRetryOptions<TResult>
): Promise<TResult> {
  const firstAttempt = await options.executeInitial();

  if (!firstAttempt.ok && firstAttempt.status === 401 && !firstAttempt.networkError) {
    const refreshed = await refreshBffSessionAfterUnauthorized(options.initialAccessToken);
    if (refreshed && options.isAuthorizedSession(refreshed.session)) {
      const retryAttempt = await options.executeRetry(refreshed);
      if (!retryAttempt.ok && retryAttempt.status === 401 && !retryAttempt.networkError) {
        await clearServerSessionCookies();
      }
      return retryAttempt;
    }
  }

  return firstAttempt;
}

export interface AuthenticatedJsonFetchOptions {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  accessToken: string;
  tenantCode?: string;
  body?: unknown;
  credentialsOmit?: boolean;
  handleNoContent?: boolean;
  invalidJsonPolicy?: 'null-fallback' | 'error';
  networkErrorStatus?: 502 | 503;
  captureDateHeader?: boolean;
}

export type AuthenticatedJsonFetchResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      noContent?: boolean;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      networkError?: boolean;
      invalidJson?: boolean;
    };

export type AuthenticatedJsonFetchWithDateResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      dateHeader: string | null;
      noContent?: boolean;
    }
  | {
      ok: false;
      status: number;
      payload: unknown;
      retryAfterHeader: string | null;
      dateHeader: string | null;
      networkError?: boolean;
      invalidJson?: boolean;
    };

/**
 * Executes an authenticated JSON fetch against the upstream backend with
 * configurable `X-Tenant-Code` injection, `credentials: 'omit'`, HTTP 204
 * handling, invalid-JSON policy, network error status, and `Date` header capture.
 */
export async function executeAuthenticatedJsonFetch(
  options: AuthenticatedJsonFetchOptions & { captureDateHeader: true }
): Promise<AuthenticatedJsonFetchWithDateResult>;
export async function executeAuthenticatedJsonFetch(
  options: AuthenticatedJsonFetchOptions & { captureDateHeader?: false }
): Promise<AuthenticatedJsonFetchResult>;
export async function executeAuthenticatedJsonFetch(
  options: AuthenticatedJsonFetchOptions
): Promise<AuthenticatedJsonFetchResult | AuthenticatedJsonFetchWithDateResult> {
  const {
    url,
    method,
    accessToken,
    tenantCode,
    body,
    credentialsOmit = false,
    handleNoContent = false,
    invalidJsonPolicy = 'null-fallback',
    networkErrorStatus = 502,
    captureDateHeader = false,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken}`,
  };

  if (tenantCode !== undefined) {
    headers['X-Tenant-Code'] = tenantCode;
  }

  const init: RequestInit = {
    method,
    headers,
    cache: 'no-store',
  };

  if (credentialsOmit) {
    init.credentials = 'omit';
  }

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    return captureDateHeader
      ? {
          ok: false,
          status: networkErrorStatus,
          payload: null,
          retryAfterHeader: null,
          dateHeader: null,
          networkError: true,
        }
      : {
          ok: false,
          status: networkErrorStatus,
          payload: null,
          retryAfterHeader: null,
          networkError: true,
        };
  }

  const dateHeader = captureDateHeader ? response.headers.get('date') : null;

  if (handleNoContent && response.status === 204) {
    return captureDateHeader
      ? {
          ok: true,
          status: 204,
          payload: null,
          noContent: true,
          dateHeader,
        }
      : {
          ok: true,
          status: 204,
          payload: null,
          noContent: true,
        };
  }

  const retryAfterHeader = response.headers.get('retry-after');
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    if (invalidJsonPolicy === 'error') {
      return captureDateHeader
        ? {
            ok: false,
            status: response.status,
            payload: null,
            retryAfterHeader,
            dateHeader,
            invalidJson: true,
          }
        : {
            ok: false,
            status: response.status,
            payload: null,
            retryAfterHeader,
            invalidJson: true,
          };
    }
    payload = null;
  }

  if (!response.ok) {
    return captureDateHeader
      ? {
          ok: false,
          status: response.status,
          payload,
          retryAfterHeader,
          dateHeader,
        }
      : {
          ok: false,
          status: response.status,
          payload,
          retryAfterHeader,
        };
  }

  return captureDateHeader
    ? {
        ok: true,
        status: response.status,
        payload,
        dateHeader,
      }
    : {
        ok: true,
        status: response.status,
        payload,
      };
}

/**
 * Safely parses a JSON request body, returning `null` if malformed.
 */
export async function readJsonBody(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * Formats a failed Zod parse into a standardized `400 SYS_002` BFF response
 * carrying a `data: Record<string, string>` field-error map.
 */
export function buildZodValidationErrorResponse(error: z.ZodError, message: string): NextResponse {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return buildBffErrorResponse(400, 'SYS_002', message, { data: fieldErrors });
}
