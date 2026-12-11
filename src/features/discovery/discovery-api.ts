import {
  bookingPolicyEnvelopeSchema,
  type BookingPolicySettings,
  discoveryErrorEnvelopeSchema,
  publicServiceListEnvelopeSchema,
  type PublicService,
} from './discovery.schemas';
import { filterActiveServices } from './service-catalog';

const SERVICE_LIST_RESOURCE = 'services';
const BOOKING_POLICY_RESOURCE = 'calendar-settings';

export const DISCOVERY_FALLBACK_ERROR_MESSAGE =
  'Không thể tải dữ liệu đặt lịch. Vui lòng thử lại sau.';

const CONNECTIVITY_ERROR_MESSAGE =
  'Không thể kết nối đến hệ thống đặt lịch. Vui lòng kiểm tra kết nối và thử lại.';
const INVALID_RESPONSE_ERROR_MESSAGE =
  'Phản hồi từ hệ thống đặt lịch không hợp lệ. Vui lòng thử lại sau.';

/**
 * Browser-facing failure from a discovery BFF request. The message is always
 * safe to render because the BFF already maps backend codes to Vietnamese copy.
 */
export class DiscoveryApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DiscoveryApiError';
  }
}

function discoveryResourcePath(tenantSlug: string, resource: string): string {
  return `/api/public/${encodeURIComponent(tenantSlug)}/${resource}`;
}

function readErrorMessage(payload: unknown): string | null {
  const parsed = discoveryErrorEnvelopeSchema.safeParse(payload);
  const message = parsed.success ? parsed.data.message?.trim() : undefined;
  return message !== undefined && message !== '' ? message : null;
}

async function fetchDiscoveryPayload(path: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
      },
    });
  } catch {
    throw new DiscoveryApiError(CONNECTIVITY_ERROR_MESSAGE);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new DiscoveryApiError(INVALID_RESPONSE_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw new DiscoveryApiError(readErrorMessage(payload) ?? DISCOVERY_FALLBACK_ERROR_MESSAGE);
  }

  return payload;
}

/**
 * Loads the Tenant Service catalog from the public BFF route. The adapter keeps
 * ACTIVE Services only so the UI never offers a Service the backend retired.
 */
export async function fetchPublicServices(tenantSlug: string): Promise<PublicService[]> {
  const payload = await fetchDiscoveryPayload(
    discoveryResourcePath(tenantSlug, SERVICE_LIST_RESOURCE)
  );
  const parsed = publicServiceListEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new DiscoveryApiError('Dữ liệu danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.');
  }

  return filterActiveServices(parsed.data.data);
}

/**
 * Loads the Tenant booking policy from the public BFF route.
 */
export async function fetchBookingPolicy(tenantSlug: string): Promise<BookingPolicySettings> {
  const payload = await fetchDiscoveryPayload(
    discoveryResourcePath(tenantSlug, BOOKING_POLICY_RESOURCE)
  );
  const parsed = bookingPolicyEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    throw new DiscoveryApiError('Dữ liệu chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.');
  }

  return parsed.data.data;
}

/**
 * Resolves a renderable Vietnamese message from a discovery query error.
 */
export function resolveDiscoveryErrorMessage(error: unknown): string {
  return error instanceof DiscoveryApiError ? error.message : DISCOVERY_FALLBACK_ERROR_MESSAGE;
}
