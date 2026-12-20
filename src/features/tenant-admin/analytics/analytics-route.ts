import { NextResponse } from 'next/server';
import type { ZodType } from 'zod';

import { parseAnalyticsQuery } from '@/features/tenant-admin/overview/overview-model';
import { DASHBOARD_DOMAIN_ERROR_MESSAGES } from '@/features/tenant-admin/overview/overview.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export interface AnalyticsRouteConfig<TOutput> {
  path: string;
  schema: ZodType<TOutput>;
  invalidDataMessage: string;
}

/**
 * Builds the GET Route Handler shared by the Tenant Administrator analytics
 * endpoints: authenticates, validates shared analytics query parameters, proxies
 * the upstream dashboard analytics path, and validates the success payload.
 */
export function createAnalyticsRoute<TOutput>(config: AnalyticsRouteConfig<TOutput>) {
  return async function GET(request: Request): Promise<NextResponse> {
    const auth = await requireTenantAdminSession(request);
    if (!auth.ok) {
      return auth.response;
    }

    const parsedQuery = parseAnalyticsQuery(new URL(request.url).searchParams);
    if (!parsedQuery.ok) {
      return buildBffErrorResponse(400, parsedQuery.errorCode, parsedQuery.message);
    }

    const { preset, fromDate, toDate, serviceId, staffId } = parsedQuery.query;
    const result = await proxyTenantBackend({
      path: config.path,
      method: 'GET',
      accessToken: auth.accessToken,
      tenantCode: auth.tenantCode,
      query: { preset, fromDate, toDate, serviceId, staffId },
    });

    if (!result.ok) {
      return buildTenantProxyErrorResponse(result, DASHBOARD_DOMAIN_ERROR_MESSAGES);
    }

    const envelope = parseBackendSuccessEnvelope(result.payload);
    const parsed = config.schema.safeParse(envelope?.data);
    if (!parsed.success) {
      return buildBffErrorResponse(502, 'SYS_005', config.invalidDataMessage);
    }

    return NextResponse.json(
      { success: true, data: parsed.data },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  };
}
