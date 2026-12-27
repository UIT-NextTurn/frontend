import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildMappedBookingErrorResponse } from '@/features/booking/booking-bff-errors';
import { loadServicePointDirectory } from '@/features/booking/service-point-directory-service';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const queryDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không đúng định dạng.');

/**
 * Service Point directory BFF handler. Resolves Tenant calendar policy and fans
 * out across `maxAdvanceBookingDays` with bounded concurrency and per-(Service, date)
 * caching so the browser receives deduplicated Service Points and eligible dates.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  const parsedTenant = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenant.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const { searchParams } = new URL(request.url);
  const serviceId = searchParams.get('serviceId')?.trim() ?? '';
  if (!serviceId) {
    const message = 'Vui lòng chọn dịch vụ.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { serviceId: message },
    });
  }

  const rawFromDate = searchParams.get('fromDate')?.trim();
  if (rawFromDate && !queryDateSchema.safeParse(rawFromDate).success) {
    const message = 'Ngày bắt đầu không đúng định dạng.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { fromDate: message },
    });
  }

  const rawSingleDate = searchParams.get('date')?.trim();
  if (rawSingleDate && !queryDateSchema.safeParse(rawSingleDate).success) {
    const message = 'Ngày không đúng định dạng.';
    return buildBffErrorResponse(400, 'SYS_002', message, {
      data: { date: message },
    });
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const result = await loadServicePointDirectory({
    backendUrl,
    tenantCode: parsedTenant.data,
    serviceId,
    fromDate: rawFromDate,
    singleDate: rawSingleDate,
  });

  if (!result.ok) {
    if (result.kind === 'mapped' && result.upstreamError) {
      return buildMappedBookingErrorResponse(result.upstreamError);
    }

    return buildBffErrorResponse(
      result.status,
      'SYS_001',
      result.message ?? 'Không thể tải danh sách điểm phục vụ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: result.data,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
