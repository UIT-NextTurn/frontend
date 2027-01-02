import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  extractInactiveTenantStatus,
  type InactiveTenantStatus,
} from '@/features/auth/tenant-verify.schema';

const backendFieldErrorMapSchema = z.record(z.string(), z.string());

export const backendErrorEnvelopeSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  data: z.unknown().nullable().optional(),
});

const backendWarningSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  retryable: z.boolean().optional(),
});

export type BackendWarning = z.infer<typeof backendWarningSchema>;

const backendSuccessEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.unknown().optional(),
  warning: z.unknown().optional(),
});

export interface BackendSuccessEnvelope {
  data: unknown;
  warning: BackendWarning | null;
}

interface ErrorCatalogEntry {
  defaultStatus: number;
  message: string;
}

const backendErrorCatalog: Record<string, ErrorCatalogEntry> = {
  SYS_002: {
    defaultStatus: 400,
    message: 'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.',
  },
  SYS_005: {
    defaultStatus: 500,
    message: 'Không thể hoàn tất thao tác do sự cố nền tảng. Vui lòng thử lại sau.',
  },
  SYS_006: {
    defaultStatus: 400,
    message: 'Thông tin lọc hoặc tham số không hợp lệ. Vui lòng kiểm tra lại và thử lại.',
  },
  SYS_008: {
    defaultStatus: 401,
    message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  },
  SYS_009: {
    defaultStatus: 403,
    message: 'Bạn không có quyền thực hiện thao tác này.',
  },
  SYS_011: {
    defaultStatus: 415,
    message: 'Định dạng dữ liệu không được hỗ trợ.',
  },
  AUTH_001: {
    defaultStatus: 400,
    message: 'Vui lòng nhập mã cơ sở.',
  },
  AUTH_002: {
    defaultStatus: 400,
    message: 'Mã cơ sở không đúng định dạng.',
  },
  AUTH_003: {
    defaultStatus: 404,
    message: 'Không tìm thấy cơ sở liên kết với tài khoản này.',
  },
  AUTH_004: {
    defaultStatus: 403,
    message: 'Cơ sở hiện chưa sẵn sàng hoạt động.',
  },
  AUTH_005: {
    defaultStatus: 401,
    message: 'Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
  },
  AUTH_006: {
    defaultStatus: 401,
    message: 'Phiên xác thực đã hết hạn. Vui lòng đăng nhập lại.',
  },
  AUTH_007: {
    defaultStatus: 401,
    message: 'Phiên xác thực không hợp lệ. Vui lòng thử đăng nhập lại.',
  },
  AUTH_008: {
    defaultStatus: 401,
    message: 'Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng đăng nhập lại.',
  },
  AUTH_009: {
    defaultStatus: 400,
    message: 'Thông tin cơ sở gửi lên không nhất quán. Vui lòng thử lại.',
  },
  AUTH_010: {
    defaultStatus: 403,
    message:
      'Tài khoản khách hàng không có quyền truy cập cổng quản lý nhân sự. Vui lòng sử dụng cổng đặt lịch dành cho khách hàng.',
  },
  AUTH_011: {
    defaultStatus: 503,
    message: 'Dịch vụ đăng nhập hiện tạm thời gián đoạn. Vui lòng thử lại sau.',
  },
  AUTH_012: {
    defaultStatus: 502,
    message: 'Không thể khởi tạo đường dẫn đăng nhập. Vui lòng thử lại.',
  },
  AUTH_013: {
    defaultStatus: 400,
    message: 'Mã xác thực không đúng hoặc đã hết hạn. Vui lòng thử lại.',
  },
  AUTH_014: {
    defaultStatus: 400,
    message: 'Mã xác thực đã hết hạn. Vui lòng yêu cầu mã mới.',
  },
  AUTH_015: {
    defaultStatus: 429,
    message: 'Bạn đã nhập sai mã xác thực quá nhiều lần. Vui lòng yêu cầu mã mới.',
  },
  AUTH_016: {
    defaultStatus: 403,
    message: 'Tài khoản đã bị tạm ngưng. Vui lòng liên hệ quản trị viên cơ sở.',
  },
  AUTH_018: {
    defaultStatus: 429,
    message: 'Bạn đã đạt giới hạn gửi mã xác thực trong ngày. Vui lòng thử lại sau 24 giờ.',
  },
  AUTH_019: {
    defaultStatus: 401,
    message: 'Mã tích hợp không hợp lệ. Vui lòng kiểm tra lại cấu hình.',
  },
  AUTH_020: {
    defaultStatus: 403,
    message: 'Tên miền này chưa được phép nhúng tiện ích cho cơ sở.',
  },
  AUTH_021: {
    defaultStatus: 401,
    message:
      'Chữ ký bảo mật không hợp lệ hoặc dữ liệu đã bị sửa đổi. Vui lòng xác thực bằng mã OTP.',
  },
  AUTH_022: {
    defaultStatus: 401,
    message: 'Phiên làm việc đã hết hạn. Vui lòng tải lại trang hoặc xác thực bằng mã OTP.',
  },
  AUTH_023: {
    defaultStatus: 401,
    message: 'Phiên theo dõi bảng điều khiển đã bị thu hồi. Vui lòng tải lại trang.',
  },
  AUTH_024: {
    defaultStatus: 409,
    message: 'Phiên xác thực tiện ích đã được sử dụng. Vui lòng khởi tạo lại kết nối.',
  },
  TENANT_001: {
    defaultStatus: 404,
    message: 'Không tìm thấy cơ sở yêu cầu.',
  },
  TENANT_002: {
    defaultStatus: 409,
    message: 'Mã cơ sở này đã được đăng ký. Vui lòng chọn mã cơ sở khác.',
  },
  TENANT_003: {
    defaultStatus: 400,
    message: 'Mã cơ sở chứa ký tự không hợp lệ. Vui lòng kiểm tra lại.',
  },
  TENANT_004: {
    defaultStatus: 403,
    message: 'Cơ sở hiện đang tạm ngưng hoạt động.',
  },
  TENANT_005: {
    defaultStatus: 402,
    message: 'Gói dịch vụ của cơ sở đã hết hạn. Vui lòng gia hạn để tiếp tục sử dụng.',
  },
  TENANT_006: {
    defaultStatus: 500,
    message: 'Không thể khởi tạo dữ liệu cho cơ sở mới. Vui lòng thử lại sau.',
  },
  TENANT_007: {
    defaultStatus: 500,
    message: 'Không thể cập nhật cấu trúc dữ liệu cho cơ sở. Vui lòng thử lại sau.',
  },
  TENANT_008: {
    defaultStatus: 400,
    message: 'Thiếu thông tin nhận diện cơ sở cho yêu cầu này. Vui lòng tải lại trang và thử lại.',
  },
  TENANT_009: {
    defaultStatus: 429,
    message:
      'Cơ sở đã đạt giới hạn hạn ngạch hoạt động. Vui lòng liên hệ quản trị viên nền tảng để nâng hạn ngạch.',
  },
  TENANT_010: {
    defaultStatus: 409,
    message:
      'Mã cơ sở hoặc email quản trị này đã được đăng ký trên nền tảng. Vui lòng kiểm tra lại.',
  },
  TENANT_011: {
    defaultStatus: 500,
    message: 'Không thể đồng bộ tài khoản quản trị với dịch vụ xác thực. Vui lòng thử lại sau.',
  },
  TENANT_012: {
    defaultStatus: 400,
    message: 'Hạn ngạch nhân sự mới không được nhỏ hơn số lượng nhân sự đang hoạt động của cơ sở.',
  },
  TENANT_013: {
    defaultStatus: 400,
    message: 'Cơ sở hiện không ở trạng thái đang hoạt động nên không thể thực hiện thao tác này.',
  },
  TENANT_014: {
    defaultStatus: 400,
    message:
      'Giá trị hạn ngạch không hợp lệ. Vui lòng nhập số nguyên dương hoặc chọn không giới hạn.',
  },
  TENANT_015: {
    defaultStatus: 400,
    message: 'Email quản trị không đúng định dạng hợp lệ. Vui lòng kiểm tra lại.',
  },
  TENANT_016: {
    defaultStatus: 409,
    message:
      'Không thể xóa vĩnh viễn cơ sở đã có dữ liệu lịch sử phiếu thứ tự, lịch hẹn hoặc đánh giá của khách hàng. Bạn có thể tạm ngưng cơ sở thay thế.',
  },
  TENANT_017: {
    defaultStatus: 400,
    message: 'Cơ sở này đã ở trạng thái tạm ngưng. Vui lòng làm mới danh sách để cập nhật.',
  },
  TENANT_018: {
    defaultStatus: 400,
    message: 'Cơ sở này đã ở trạng thái đang hoạt động. Vui lòng làm mới danh sách để cập nhật.',
  },
  TENANT_019: {
    defaultStatus: 400,
    message:
      'Hồ sơ cơ sở không còn ở trạng thái chờ phê duyệt. Vui lòng làm mới danh sách để cập nhật.',
  },
  TENANT_020: {
    defaultStatus: 400,
    message: 'Vui lòng nhập lý do từ chối hồ sơ đăng ký cơ sở.',
  },
  TENANT_021: {
    defaultStatus: 400,
    message: 'Cơ sở hiện không ở trạng thái tạm ngưng nên không thể kích hoạt lại.',
  },
  TENANT_022: {
    defaultStatus: 409,
    message: 'Tên miền hoặc địa chỉ gốc này đã tồn tại trong danh sách được phép nhúng.',
  },
  TENANT_023: {
    defaultStatus: 400,
    message:
      'Địa chỉ gốc (origin) không hợp lệ. Chỉ chấp nhận định dạng https://domain[:port] hoặc http://localhost[:port], không chứa đường dẫn hay ký tự đại diện.',
  },
  TENANT_024: {
    defaultStatus: 404,
    message: 'Không tìm thấy tên miền được phép nhúng tương ứng với cơ sở này.',
  },
  QUEUE_006: {
    defaultStatus: 409,
    message:
      'Lịch hẹn này đã có phiếu thứ tự đang hoạt động trong hàng đợi. Vui lòng kiểm tra lại danh sách hàng đợi.',
  },
  TICKET_001: {
    defaultStatus: 404,
    message:
      'Không tìm thấy phiếu thứ tự trong hàng đợi hiện tại. Vui lòng làm mới bảng hàng đợi để cập nhật.',
  },
  TICKET_002: {
    defaultStatus: 400,
    message:
      'Trạng thái phiếu thứ tự đã thay đổi và không còn phù hợp cho thao tác này. Vui lòng kiểm tra lại trạng thái mới nhất.',
  },
  TICKET_010: {
    defaultStatus: 400,
    message:
      'Dịch vụ hiện không tồn tại hoặc đang tạm ngưng tiếp nhận. Vui lòng chọn dịch vụ khác hoặc nhờ nhân viên quầy hỗ trợ.',
  },
  TICKET_014: {
    defaultStatus: 400,
    message:
      'Lịch hẹn này không diễn ra trong ngày hôm nay nên chưa thể check-in lấy phiếu thứ tự. Vui lòng kiểm tra lại ngày hẹn hoặc nhờ nhân viên quầy hỗ trợ.',
  },
  TICKET_016: {
    defaultStatus: 409,
    message:
      'Nền tảng cấp phiếu thứ tự đang xử lý nhiều yêu cầu cùng lúc. Vui lòng thử lại sau giây lát.',
  },
  TICKET_017: {
    defaultStatus: 429,
    message:
      'Cơ sở đã đạt hạn ngạch phát hành phiếu thứ tự trong ngày hôm nay. Vui lòng liên hệ nhân viên quầy để được hỗ trợ.',
  },
};

export interface MapBackendErrorInput {
  upstreamStatus: number;
  payload: unknown;
  retryAfterHeader?: string | null;
}

export interface MappedBackendError {
  status: number;
  errorCode: string;
  message: string;
  data?: Record<string, string>;
  retryAfterSeconds?: number;
  tenantStatus?: InactiveTenantStatus;
  recognized: boolean;
}

export interface MappedBackendErrorOverrides {
  status?: number;
  errorCode?: string;
  message?: string;
  data?: Record<string, string>;
  extra?: Record<string, unknown>;
}

/**
 * Parses an optional Retry-After header expressed as delta-seconds or an HTTP date.
 */
export function parseRetryAfterSeconds(
  header: string | null | undefined,
  now: number = Date.now()
): number | undefined {
  if (!header) {
    return undefined;
  }

  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }

  if (/^[-+]\d+$/.test(trimmed)) {
    return undefined;
  }

  const timestamp = Date.parse(trimmed);
  if (Number.isNaN(timestamp)) {
    return undefined;
  }

  return Math.max(0, Math.ceil((timestamp - now) / 1000));
}

/**
 * Reads an optional warning from an HTTP 200 success envelope without failing the payload.
 */
export function readBackendWarning(payload: unknown): BackendWarning | null {
  const envelope = backendSuccessEnvelopeSchema.safeParse(payload);
  if (!envelope.success || envelope.data.warning === undefined || envelope.data.warning === null) {
    return null;
  }

  const warning = backendWarningSchema.safeParse(envelope.data.warning);
  return warning.success ? warning.data : null;
}

/**
 * Parses a success envelope, preserving an optional warning alongside its data.
 */
export function parseBackendSuccessEnvelope(payload: unknown): BackendSuccessEnvelope | null {
  const envelope = backendSuccessEnvelopeSchema.safeParse(payload);
  if (!envelope.success) {
    return null;
  }

  return {
    data: envelope.data.data,
    warning: readBackendWarning(payload),
  };
}

function parseFieldErrorMap(payload: unknown): Record<string, string> | undefined {
  const parsed = backendFieldErrorMapSchema.safeParse(payload);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    return undefined;
  }

  return parsed.data;
}

function resolveStatus(upstreamStatus: number, catalogEntry?: ErrorCatalogEntry): number {
  if (upstreamStatus >= 400 && upstreamStatus < 500) {
    return upstreamStatus;
  }

  return catalogEntry?.defaultStatus ?? (upstreamStatus >= 400 ? upstreamStatus : 502);
}

function rateLimitMessage(retryAfterSeconds: number | undefined): string {
  return retryAfterSeconds === undefined
    ? 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau.'
    : `Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau ${retryAfterSeconds} giây.`;
}

function fallbackMessageForStatus(status: number): string {
  if (status === 401) {
    return backendErrorCatalog.SYS_008.message;
  }
  if (status === 403) {
    return backendErrorCatalog.SYS_009.message;
  }
  if (status === 404) {
    return 'Không tìm thấy dữ liệu yêu cầu.';
  }
  if (status === 409) {
    return 'Dữ liệu đã thay đổi hoặc thao tác không thể thực hiện lúc này. Vui lòng làm mới và thử lại.';
  }
  if (status === 415) {
    return backendErrorCatalog.SYS_011.message;
  }
  if (status === 429) {
    return rateLimitMessage(undefined);
  }
  if (status >= 500) {
    return 'Nền tảng đang gặp sự cố. Vui lòng thử lại sau.';
  }
  return 'Yêu cầu không hợp lệ. Vui lòng kiểm tra lại thông tin và thử lại.';
}

/**
 * Translates a backend error envelope or bare HTTP failure into a Vietnamese recovery surface.
 * Internal error codes remain available as machine identifiers but never appear in the message.
 */
export function mapBackendErrorEnvelope(input: MapBackendErrorInput): MappedBackendError {
  const envelope = backendErrorEnvelopeSchema.safeParse(input.payload);
  const errorCode = envelope.success ? envelope.data.errorCode : undefined;
  const fieldErrors = envelope.success ? parseFieldErrorMap(envelope.data.data) : undefined;
  const retryAfterSeconds = parseRetryAfterSeconds(input.retryAfterHeader);
  const catalogEntry = errorCode ? backendErrorCatalog[errorCode] : undefined;
  const status = resolveStatus(input.upstreamStatus, catalogEntry);
  const tenantStatus =
    errorCode === 'AUTH_004' && envelope.success
      ? extractInactiveTenantStatus(envelope.data.message)
      : undefined;

  if (errorCode === 'AUTH_017') {
    const message =
      retryAfterSeconds === undefined
        ? 'Vui lòng chờ một chút trước khi yêu cầu mã xác thực mới.'
        : `Vui lòng chờ ${retryAfterSeconds} giây trước khi yêu cầu mã xác thực mới.`;
    return {
      status,
      errorCode,
      message,
      retryAfterSeconds,
      recognized: true,
    };
  }

  if (catalogEntry && errorCode) {
    if (errorCode === 'SYS_002') {
      return {
        status: 400,
        errorCode,
        message: catalogEntry.message,
        data: fieldErrors,
        recognized: true,
      };
    }

    const appendRetryAfter =
      input.upstreamStatus === 429 &&
      retryAfterSeconds !== undefined &&
      errorCode !== 'AUTH_018' &&
      errorCode !== 'TICKET_017';
    const message = appendRetryAfter
      ? `${catalogEntry.message} Vui lòng thử lại sau ${retryAfterSeconds} giây.`
      : catalogEntry.message;

    return {
      status,
      errorCode,
      message,
      retryAfterSeconds,
      tenantStatus,
      recognized: true,
    };
  }

  if (input.upstreamStatus === 409) {
    return {
      status: 409,
      errorCode: errorCode ?? 'SYS_001',
      message: fallbackMessageForStatus(409),
      recognized: true,
    };
  }

  if (input.upstreamStatus === 429) {
    return {
      status: 429,
      errorCode: errorCode ?? 'SYS_001',
      message: rateLimitMessage(retryAfterSeconds),
      retryAfterSeconds,
      recognized: true,
    };
  }

  return {
    status,
    errorCode: errorCode ?? 'SYS_001',
    message: fallbackMessageForStatus(status),
    retryAfterSeconds,
    recognized: false,
  };
}

/**
 * Creates a standardized JSON error envelope returned by Next.js BFF Route Handlers.
 */
export function buildBffErrorResponse(
  status: number,
  errorCode: string,
  message: string,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      errorCode,
      message,
      ...extra,
    },
    { status }
  );
}

/**
 * Builds a standardized JSON error envelope from an already mapped backend failure.
 */
function buildMappedErrorResponse(
  mapped: MappedBackendError,
  overrides: MappedBackendErrorOverrides = {}
): NextResponse {
  const body: Record<string, unknown> = {
    success: false,
    errorCode: overrides.errorCode ?? mapped.errorCode,
    message: overrides.message ?? mapped.message,
  };

  const data = overrides.data ?? mapped.data;
  if (data) {
    body.data = data;
  }
  if (mapped.tenantStatus) {
    body.tenantStatus = mapped.tenantStatus;
  }
  if (mapped.retryAfterSeconds !== undefined) {
    body.retryAfterSeconds = mapped.retryAfterSeconds;
  }
  if (overrides.extra) {
    Object.assign(body, overrides.extra);
  }

  const response = NextResponse.json(body, { status: overrides.status ?? mapped.status });
  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  return response;
}

/**
 * Maps an upstream backend failure and builds the BFF response, including Retry-After.
 */
export function buildMappedBackendErrorResponse(
  input: MapBackendErrorInput,
  overrides: MappedBackendErrorOverrides = {}
): NextResponse {
  return buildMappedErrorResponse(mapBackendErrorEnvelope(input), overrides);
}

/**
 * Normalizes backend OIDC exchange or refresh error envelopes into Vietnamese BFF responses.
 */
export function buildMappedAuthErrorResponse(
  upstreamStatus: number,
  payload: unknown,
  retryAfterHeader?: string | null
): NextResponse {
  const mapped = mapBackendErrorEnvelope({ upstreamStatus, payload, retryAfterHeader });

  if (!mapped.recognized) {
    return buildBffErrorResponse(
      upstreamStatus >= 400 ? upstreamStatus : 502,
      mapped.errorCode,
      'Không thể hoàn tất đăng nhập. Vui lòng thử lại.'
    );
  }

  return buildMappedErrorResponse(mapped);
}
