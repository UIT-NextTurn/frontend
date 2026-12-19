import { NextResponse } from 'next/server';

import {
  configureIdpSchema,
  IDP_DOMAIN_ERROR_MESSAGES,
  tenantIdpResponseSchema,
} from '@/features/tenant-admin/sso/idp-settings.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  readUpstreamError,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/auth/idp',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    const { errorCode } = readUpstreamError(result.payload);
    if (result.status === 404 && errorCode === 'ADMIN_008') {
      return NextResponse.json({
        success: true,
        data: {
          configured: false,
          config: null,
        },
      });
    }
    return buildTenantProxyErrorResponse(result, IDP_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = tenantIdpResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc cấu hình nhà cung cấp danh tính. Vui lòng thử lại.'
    );
  }

  return NextResponse.json({
    success: true,
    data: {
      configured: true,
      config: {
        providerId: parsed.data.providerId,
        displayName: parsed.data.displayName,
        clientId: parsed.data.clientId,
        emailDomains: parsed.data.emailDomains,
        enabled: parsed.data.enabled,
      },
    },
  });
}

export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = configureIdpSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string' && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.',
      { data: fieldErrors }
    );
  }

  const payload = {
    providerType: parsed.data.providerType,
    displayName: parsed.data.displayName,
    clientId: parsed.data.clientId,
    clientSecret: parsed.data.clientSecret,
    emailDomain: parsed.data.emailDomain.toLowerCase(),
    ...(parsed.data.discoveryUrl ? { discoveryUrl: parsed.data.discoveryUrl } : {}),
  };

  const result = await proxyTenantBackend({
    path: '/api/v1/auth/idp',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: payload,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, IDP_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const config = tenantIdpResponseSchema.safeParse(envelope?.data);
  if (!config.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Đã lưu cấu hình nhưng không thể đọc lại thông tin nhà cung cấp danh tính.'
    );
  }

  return NextResponse.json({
    success: true,
    data: {
      configured: true,
      config: {
        providerId: config.data.providerId,
        displayName: config.data.displayName,
        clientId: config.data.clientId,
        emailDomains: config.data.emailDomains,
        enabled: config.data.enabled,
      },
    },
  });
}

export async function DELETE(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/auth/idp',
    method: 'DELETE',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, IDP_DOMAIN_ERROR_MESSAGES);
  }

  return NextResponse.json({
    success: true,
    data: {
      configured: false,
      config: null,
    },
  });
}
