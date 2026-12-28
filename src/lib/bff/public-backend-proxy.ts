import 'server-only';

import { NextResponse } from 'next/server';

import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  type MapBackendErrorInput,
} from '@/lib/bff/envelope';
import { buildUpstreamUrl } from '@/lib/bff/portal-auth-proxy';
import { getServerEnv } from '@/lib/env';

export interface PublicBackendProxyMessages {
  configError: string;
  networkError: string;
  invalidJson: string;
}

export interface ProxyPublicBackendInput {
  path: string;
  method?: 'GET' | 'POST';
  tenantCode?: string;
  query?: Record<string, string | undefined> | URLSearchParams;
  headers?: Record<string, string | undefined>;
  body?: unknown;
  messages: PublicBackendProxyMessages;
}

export interface PublicBackendUpstreamFailure extends MapBackendErrorInput {
  ok: false;
  kind: 'upstream';
  upstreamStatus: number;
  payload: unknown;
  retryAfterHeader: string | null;
}

export interface PublicBackendTransportFailure {
  ok: false;
  kind: 'transport';
  response: NextResponse;
}

export type ProxyPublicBackendFailure =
  PublicBackendTransportFailure | PublicBackendUpstreamFailure;

export type ProxyPublicBackendResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      backendUrl: string;
    }
  | ProxyPublicBackendFailure;

/**
 * Proxies an unauthenticated public BFF request to the upstream Spring Boot API
 * with `cache: 'no-store'` and `credentials: 'omit'`, injecting `X-Tenant-Code`
 * when `tenantCode` is provided and mapping configuration, network, and
 * invalid-JSON failures with caller-supplied Vietnamese fallback copy.
 */
export async function proxyPublicBackend(
  input: ProxyPublicBackendInput
): Promise<ProxyPublicBackendResult> {
  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      kind: 'transport',
      response: buildBffErrorResponse(503, 'SYS_001', input.messages.configError),
    };
  }

  const url = input.query
    ? buildUpstreamUrl(backendUrl, input.path, input.query)
    : `${backendUrl}${input.path}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (input.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (input.tenantCode !== undefined) {
    headers['X-Tenant-Code'] = input.tenantCode;
  }

  if (input.headers) {
    for (const [key, value] of Object.entries(input.headers)) {
      if (value !== undefined) {
        headers[key] = value;
      }
    }
  }

  const init: RequestInit = {
    method: input.method ?? 'GET',
    cache: 'no-store',
    credentials: 'omit',
    headers,
  };

  if (input.body !== undefined) {
    init.body = JSON.stringify(input.body);
  }

  let upstream: Response;
  try {
    upstream = await fetch(url, init);
  } catch {
    return {
      ok: false,
      kind: 'transport',
      response: buildBffErrorResponse(503, 'SYS_001', input.messages.networkError),
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      kind: 'transport',
      response: buildBffErrorResponse(
        upstream.status === 503 ? 503 : 502,
        'SYS_001',
        input.messages.invalidJson
      ),
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      kind: 'upstream',
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    };
  }

  return {
    ok: true,
    status: upstream.status,
    payload,
    backendUrl,
  };
}

/**
 * Converts a failed `proxyPublicBackend` result into a `NextResponse`,
 * returning transport errors directly and delegating upstream HTTP errors to an
 * optional route-specific mapper (defaulting to `buildMappedBackendErrorResponse`).
 */
export function buildPublicProxyErrorResponse(
  failure: ProxyPublicBackendFailure,
  mapUpstreamFailure: (
    upstream: PublicBackendUpstreamFailure
  ) => NextResponse = buildMappedBackendErrorResponse
): NextResponse {
  if (failure.kind === 'transport') {
    return failure.response;
  }

  return mapUpstreamFailure(failure);
}

/**
 * Wraps a public BFF success payload in `{ success: true, data }` with
 * `Cache-Control: no-store`.
 */
export function buildPublicJsonResponse(data: unknown, status = 200): NextResponse {
  return NextResponse.json(
    {
      success: true,
      data,
    },
    {
      status,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
