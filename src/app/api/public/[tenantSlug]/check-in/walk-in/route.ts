import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { buildPublicProxyErrorResponse, proxyPublicBackend } from '@/lib/bff/public-backend-proxy';
import {
  buildIssuedPublicTicketResponse,
  enforceReceptionPointTokenFromBody,
  mapPublicCheckInErrorResponse,
} from '@/lib/bff/public-check-in';

const walkInCheckInBodySchema = z.object({
  serviceId: z.string().trim().min(1).optional(),
  customerPhone: z
    .string()
    .trim()
    .regex(/^[0-9]{10}$/, 'Số điện thoại phải gồm đúng 10 chữ số.')
    .refine(
      (value) => value !== '0000000000',
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    ),
  customerName: z.string().trim().max(150, 'Họ tên không vượt quá 150 ký tự.').optional(),
  receptionQrToken: z.unknown(),
});

/**
 * Public Walk-In Check-In BFF route (`POST /api/public/[tenantSlug]/check-in/walk-in`).
 * Enforces Ticket 01 Reception Point pre-flight guard before calling backend,
 * rejects placeholder phones (`0000000000`), runs post-issuance telemetry
 * assertion, and strips PII from the returned Queue Ticket.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu gửi lên không hợp lệ.');
  }

  // Enforce Ticket 01 Reception Point guard before any other validation or backend call.
  const guard = enforceReceptionPointTokenFromBody(rawBody);
  if (!guard.ok) {
    return guard.response;
  }

  const parsedBody = walkInCheckInBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedBody.error.issues) {
      const key = String(issue.path[0] ?? 'customerPhone');
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Vui lòng kiểm tra lại thông tin số điện thoại và dịch vụ.',
      { data: fieldErrors }
    );
  }

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/check-in/walk-in',
    method: 'POST',
    tenantCode: parsedTenantCode.data,
    body: {
      ...(parsedBody.data.serviceId ? { serviceId: parsedBody.data.serviceId } : {}),
      customerPhone: parsedBody.data.customerPhone,
      ...(parsedBody.data.customerName ? { customerName: parsedBody.data.customerName } : {}),
      receptionQrToken: guard.receptionQrToken,
    },
    messages: {
      configError: 'Nền tảng lấy số trực tiếp chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng lấy số trực tiếp. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi phát hành phiếu không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, (upstream) =>
      mapPublicCheckInErrorResponse(upstream, (mapped) => {
        if (mapped.errorCode === 'TICKET_015') {
          return buildBffErrorResponse(
            409,
            'TICKET_015',
            'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.'
          );
        }

        if (mapped.errorCode === 'TICKET_011') {
          return buildBffErrorResponse(
            400,
            'TICKET_011',
            'Hiện chưa thể lấy số trực tiếp cho dịch vụ này.'
          );
        }

        return null;
      })
    );
  }

  return buildIssuedPublicTicketResponse(proxied.payload, {
    path: 'POST /api/v1/public/check-in/walk-in',
    tenantCode: parsedTenantCode.data,
  });
}
