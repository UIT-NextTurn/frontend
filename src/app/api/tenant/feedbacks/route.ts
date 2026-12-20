import { NextResponse } from 'next/server';

import {
  FEEDBACK_DOMAIN_ERROR_MESSAGES,
  feedbackResponseSchema,
} from '@/features/tenant-admin/feedback/feedback.schema';
import { parseFeedbackQuery } from '@/features/tenant-admin/feedback/feedback-model';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(request.url);
  const parsedQuery = parseFeedbackQuery(url.searchParams);
  if (!parsedQuery.ok) {
    return buildBffErrorResponse(400, parsedQuery.errorCode, parsedQuery.message);
  }

  const pageReq = resolvePageRequest({
    page: url.searchParams.get('page'),
    size: url.searchParams.get('size'),
  });

  const result = await proxyTenantBackend({
    path: '/api/v1/feedbacks',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      page: String(pageReq.backendPage),
      size: String(pageReq.size),
      ...parsedQuery.query,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, FEEDBACK_DOMAIN_ERROR_MESSAGES);
  }

  const normalized = normalizePaginatedResult(result.payload, feedbackResponseSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu đánh giá trải nghiệm trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: normalized },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
