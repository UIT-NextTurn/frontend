import { NextResponse } from 'next/server';

import {
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  SHIFT_CANCEL_SYS_005_MESSAGE,
} from '@/features/tenant-admin/schedule/schedule.schema';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface ShiftCancelContext {
  params: Promise<{ shiftId: string }>;
}

/**
 * Cancels a shift strictly via `PUT /api/v1/calendar/shifts/{id}/cancel` (never DELETE).
 * Catches `500 SYS_005` with the ISS-008 recovery copy guiding the admin to edit hours instead.
 */
export async function PUT(request: Request, context: ShiftCancelContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { shiftId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/calendar/shifts/${encodeURIComponent(shiftId)}/cancel`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, {
      ...CALENDAR_DOMAIN_ERROR_MESSAGES,
      SYS_005: () => SHIFT_CANCEL_SYS_005_MESSAGE,
    });
  }

  return NextResponse.json({ success: true });
}
