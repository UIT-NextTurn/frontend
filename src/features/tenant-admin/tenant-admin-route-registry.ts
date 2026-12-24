export type TenantAdminNavGroupId =
  'live-operations' | 'resources-and-schedule' | 'engagement-and-config';

export type TenantAdminNavIcon =
  | 'activity'
  | 'barChart'
  | 'briefcase'
  | 'users'
  | 'calendar'
  | 'qrCode'
  | 'messageSquare'
  | 'bell'
  | 'code'
  | 'shieldCheck';

export interface TenantAdminNavGroupDefinition {
  id: TenantAdminNavGroupId;
  label: string;
}

export interface TenantAdminRouteEntry {
  id: string;
  segment: string;
  label: string;
  overviewDescription: string;
  icon: TenantAdminNavIcon;
  group: TenantAdminNavGroupId;
  exact: boolean;
  disabled?: boolean;
}

/**
 * Canonical three-group navigation structure for the Tenant Administrator
 * Operational rail, aligned with GLOSSARY.md and DESIGN-SYSTEM.md.
 */
export const TENANT_ADMIN_NAV_GROUP_DEFINITIONS: readonly TenantAdminNavGroupDefinition[] = [
  {
    id: 'live-operations',
    label: 'Vận hành trực tiếp',
  },
  {
    id: 'resources-and-schedule',
    label: 'Tài nguyên và lịch',
  },
  {
    id: 'engagement-and-config',
    label: 'Tương tác và cấu hình',
  },
] as const;

/**
 * Single source of truth for all Tenant Administrator modules under `/<tenantSlug>/tenant/*`.
 * Both the persistent sidebar (`tenant-admin-nav.ts`) and Overview quick links
 * (`overview-screen.tsx`) derive their routes, labels, and descriptions from this registry.
 */
export const TENANT_ADMIN_ROUTE_REGISTRY: readonly TenantAdminRouteEntry[] = [
  {
    id: 'overview',
    segment: '',
    label: 'Tổng quan cơ sở',
    overviewDescription: 'Theo dõi chỉ số vận hành trực tiếp và cảnh báo vượt định mức tại quầy.',
    icon: 'activity',
    group: 'live-operations',
    exact: true,
  },
  {
    id: 'analytics',
    segment: 'analytics',
    label: 'Phân tích và báo cáo',
    overviewDescription: 'Xem báo cáo hủy lịch, vắng mặt, hiệu suất dịch vụ và xu hướng hài lòng.',
    icon: 'barChart',
    group: 'live-operations',
    exact: false,
  },
  {
    id: 'services',
    segment: 'services',
    label: 'Danh mục dịch vụ',
    overviewDescription: 'Quản lý dịch vụ, thời lượng chuẩn, đơn giá và trạng thái hoạt động.',
    icon: 'briefcase',
    group: 'resources-and-schedule',
    exact: false,
  },
  {
    id: 'staff',
    segment: 'staff',
    label: 'Nhân sự',
    overviewDescription: 'Quản lý tài khoản cơ sở, điểm phục vụ và phân công dịch vụ.',
    icon: 'users',
    group: 'resources-and-schedule',
    exact: false,
  },
  {
    id: 'schedule',
    segment: 'schedule',
    label: 'Lịch ca làm việc',
    overviewDescription:
      'Lập lịch ca theo điểm phục vụ hoặc dịch vụ và cấu hình chính sách đặt hẹn.',
    icon: 'calendar',
    group: 'resources-and-schedule',
    exact: false,
  },
  {
    id: 'reception-points',
    segment: 'reception-points',
    label: 'Điểm tiếp đón',
    overviewDescription: 'Tạo điểm tiếp đón, xem mã QR động hoặc in mã QR tĩnh tại quầy.',
    icon: 'qrCode',
    group: 'resources-and-schedule',
    exact: false,
  },
  {
    id: 'feedback',
    segment: 'feedback',
    label: 'Đánh giá trải nghiệm',
    overviewDescription: 'Theo dõi đánh giá trải nghiệm của khách hàng và xu hướng hài lòng.',
    icon: 'messageSquare',
    group: 'engagement-and-config',
    exact: false,
  },
  {
    id: 'notifications',
    segment: 'notifications',
    label: 'Thông báo',
    overviewDescription: 'Quản lý mẫu thông báo, xem nhật ký gửi và quét nhắc lịch hẹn.',
    icon: 'bell',
    group: 'engagement-and-config',
    exact: false,
  },
  {
    id: 'widget',
    segment: 'widget',
    label: 'Tích hợp Widget',
    overviewDescription: 'Xem cấu hình nhúng tiện ích đặt lịch vào trang web cơ sở.',
    icon: 'code',
    group: 'engagement-and-config',
    exact: false,
  },
  {
    id: 'sso',
    segment: 'sso',
    label: 'Đăng nhập doanh nghiệp',
    overviewDescription: 'Cấu hình nhà cung cấp danh tính cho nhân sự đăng nhập tập trung.',
    icon: 'shieldCheck',
    group: 'engagement-and-config',
    exact: false,
  },
] as const;

/**
 * Builds the canonical Tenant Administrator href for a registered route segment.
 */
export function buildTenantAdminRouteHref(tenantSlug: string, segment: string): string {
  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;
  return segment ? `${base}/${segment}` : base;
}
