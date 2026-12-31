import {
  computePortalDestination,
  staffRoleSchema,
  type StaffRole,
} from '@/features/auth/auth-session.schema';
import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';

const TENANT_PORTAL_ROUTE_PATTERN = /^\/([^/?#]+)\/(?:tenant|counter)(?:\/|$)/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const PLACEHOLDER_ORIGIN = 'http://nextturn.local';

/**
 * Sanitizes a relative return path (`next`), rejecting external origins,
 * protocol-relative URLs, backslash smuggling, `/api/*` paths, and `/login`,
 * `/admin/login`, or `/auth/callback` redirect loops.
 */
export function sanitizeNextPath(rawNext: string | null | undefined): string | null {
  if (typeof rawNext !== 'string') {
    return null;
  }

  const trimmed = rawNext.trim();
  if (
    !trimmed ||
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('\\') ||
    CONTROL_CHAR_PATTERN.test(trimmed)
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, PLACEHOLDER_ORIGIN);
  } catch {
    return null;
  }

  if (parsed.origin !== PLACEHOLDER_ORIGIN) {
    return null;
  }

  const { pathname, search } = parsed;
  if (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/admin/login' ||
    pathname.startsWith('/admin/login/') ||
    pathname === '/auth/callback' ||
    pathname.startsWith('/auth/callback/')
  ) {
    return null;
  }

  return `${pathname}${search}`;
}

/**
 * Checks whether a path belongs to the Platform Governance console (`/admin` or
 * `/admin/*` excluding `/admin/login`).
 */
export function isAdminRoutePath(rawPath: string | null | undefined): boolean {
  const safePath = sanitizeNextPath(rawPath);
  if (!safePath) {
    return false;
  }

  const pathname = safePath.split('?')[0] ?? '';
  return pathname === '/admin' || pathname.startsWith('/admin/');
}

/**
 * Extracts and validates the Tenant code from `/<tenantSlug>/tenant/*` or
 * `/<tenantSlug>/counter/*` routes.
 */
export function extractTenantCodeFromPath(rawPath: string | null | undefined): string | null {
  if (typeof rawPath !== 'string') {
    return null;
  }

  const trimmed = rawPath.trim();
  const match = TENANT_PORTAL_ROUTE_PATTERN.exec(trimmed);
  if (!match?.[1]) {
    return null;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]);
  } catch {
    return null;
  }

  const parsed = tenantCodeSchema.safeParse(decoded);
  return parsed.success ? parsed.data : null;
}

export type LoginRedirectReason = 'expired' | 'unavailable';

export interface BuildLoginRedirectOptions {
  nextPath?: string | null;
  reason?: LoginRedirectReason;
  tenantCode?: string | null;
  portal?: 'admin' | 'tenant';
}

/**
 * Builds a context-preserving `/login` or `/admin/login` redirect URL with
 * optional `reason=expired` or `reason=unavailable`, `tenantCode` (for Tenant
 * portals), and sanitized `next` query parameters.
 */
export function buildLoginRedirectUrl({
  nextPath,
  reason,
  tenantCode,
  portal,
}: BuildLoginRedirectOptions = {}): string {
  const safeNext = sanitizeNextPath(nextPath);
  const isAdmin = portal ? portal === 'admin' : Boolean(safeNext && isAdminRoutePath(safeNext));
  const basePath = isAdmin ? '/admin/login' : '/login';
  const params = new URLSearchParams();

  if (reason === 'expired' || reason === 'unavailable') {
    params.set('reason', reason);
  }

  if (!isAdmin) {
    const parsedExplicitTenant = tenantCode ? tenantCodeSchema.safeParse(tenantCode) : null;
    const resolvedTenantCode = parsedExplicitTenant?.success
      ? parsedExplicitTenant.data
      : extractTenantCodeFromPath(safeNext);

    if (resolvedTenantCode) {
      params.set('tenantCode', resolvedTenantCode);
    }
  }

  if (safeNext && (!isAdmin || isAdminRoutePath(safeNext))) {
    params.set('next', safeNext);
  }

  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

/**
 * Validates a saved post-login `next` path against the authenticated user's
 * `primaryRole` and `tenantCode`, falling back to `computePortalDestination` on
 * any mismatch or invalid path.
 */
export function resolvePostLoginDestination(
  primaryRole: StaffRole | (string & {}),
  tenantCode: string | null | undefined,
  savedNextPath: string | null | undefined
): string | null {
  const fallback = computePortalDestination(primaryRole, tenantCode);
  if (!fallback) {
    return null;
  }

  const safeNext = sanitizeNextPath(savedNextPath);
  if (!safeNext) {
    return fallback;
  }

  const parsedRole = staffRoleSchema.safeParse(primaryRole);
  if (!parsedRole.success) {
    return fallback;
  }

  const pathname = safeNext.split('?')[0] ?? '';

  if (parsedRole.data === 'SUPERADMIN') {
    return isAdminRoutePath(pathname) ? safeNext : fallback;
  }

  const parsedTenant = tenantCodeSchema.safeParse(tenantCode);
  if (!parsedTenant.success) {
    return fallback;
  }

  const slug = parsedTenant.data;
  const counterPrefix = `/${slug}/counter`;
  const tenantPrefix = `/${slug}/tenant`;

  const matchesCounter = pathname === counterPrefix || pathname.startsWith(`${counterPrefix}/`);
  const matchesTenant = pathname === tenantPrefix || pathname.startsWith(`${tenantPrefix}/`);

  if (parsedRole.data === 'TENANT_ADMIN') {
    return matchesTenant || matchesCounter ? safeNext : fallback;
  }

  // COUNTER_STAFF
  return matchesCounter ? safeNext : fallback;
}

/**
 * Returns a plain-language Vietnamese label describing the return destination
 * shown on `/login` and `/admin/login` when `next` is present.
 */
export function describeReturnDestination(nextPath: string | null | undefined): string | null {
  const safeNext = sanitizeNextPath(nextPath);
  if (!safeNext) {
    return null;
  }

  const pathname = safeNext.split('?')[0] ?? '';

  if (pathname === '/admin') {
    return 'Tổng quan nền tảng';
  }
  if (pathname === '/admin/tenants' || pathname.startsWith('/admin/tenants/')) {
    return 'Quản lý cơ sở';
  }
  if (pathname === '/admin/quotas' || pathname.startsWith('/admin/quotas/')) {
    return 'Theo dõi hạn ngạch';
  }

  const tenantMatch = /^\/[^/]+\/(counter|tenant)(?:\/(.*))?$/.exec(pathname);
  if (!tenantMatch) {
    return null;
  }

  const [, surface, subPath = ''] = tenantMatch;
  const normalizedSub = subPath.replace(/\/+$/, '');

  if (surface === 'counter') {
    if (normalizedSub === 'intake' || normalizedSub.startsWith('intake/')) {
      return 'Tiếp nhận tại quầy';
    }
    if (normalizedSub === 'qr/stand' || normalizedSub.startsWith('qr/stand/')) {
      return 'Màn hình hiển thị QR';
    }
    if (normalizedSub === 'qr' || normalizedSub.startsWith('qr/')) {
      return 'Màn hình QR Điểm tiếp đón';
    }
    return 'Bảng điều phối hàng đợi';
  }

  switch (normalizedSub.split('/')[0]) {
    case '':
      return 'Tổng quan cơ sở';
    case 'schedule':
      return 'Lịch làm việc';
    case 'services':
      return 'Danh mục dịch vụ';
    case 'staff':
      return 'Nhân sự cơ sở';
    case 'reception-points':
      return 'Điểm tiếp đón';
    case 'analytics':
      return 'Báo cáo & thống kê';
    case 'feedback':
      return 'Đánh giá khách hàng';
    case 'notifications':
      return 'Thông báo';
    case 'widget':
      return 'Tiện ích đặt lịch';
    case 'sso':
      return 'Cấu hình đăng nhập (SSO)';
    default:
      return 'Cổng quản trị cơ sở';
  }
}
