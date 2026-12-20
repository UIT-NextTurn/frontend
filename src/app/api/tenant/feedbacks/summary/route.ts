import { NextResponse } from 'next/server';

import {
  FEEDBACK_DOMAIN_ERROR_MESSAGES,
  feedbackSummaryResponseSchema,
} from '@/features/tenant-admin/feedback/feedback.schema';
import { parseFeedbackQuery } from '@/features/tenant-admin/feedback/feedback-model';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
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

  const parsedQuery = parseFeedbackQuery(new URL(request.url).searchParams);
  if (!parsedQuery.ok) {
    return buildBffErrorResponse(400, parsedQuery.errorCode, parsedQuery.message);
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/feedbacks/summary',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: parsedQuery.query,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, FEEDBACK_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = feedbackSummaryResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu tổng hợp đánh giá trải nghiệm trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
