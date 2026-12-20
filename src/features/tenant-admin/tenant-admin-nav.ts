export type TenantAdminNavIcon =
  | 'activity'
  | 'briefcase'
  | 'users'
  | 'calendar'
  | 'qrCode'
  | 'messageSquare'
  | 'bell'
  | 'code'
  | 'shieldCheck';

export interface TenantAdminNavItem {
  id: string;
  label: string;
  href: string;
  icon: TenantAdminNavIcon;
  exact?: boolean;
  disabled?: boolean;
}

export interface TenantAdminNavGroup {
  id: 'live-operations' | 'resources-and-schedule' | 'engagement-and-config';
  label: string;
  items: TenantAdminNavItem[];
}

/**
 * Builds the three-group navigation structure for the Tenant Administrator
 * Operational rail, aligned with GLOSSARY.md and DESIGN-SYSTEM.md.
 */
export function buildTenantAdminNavGroups(tenantSlug: string): TenantAdminNavGroup[] {
  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;

  return [
    {
      id: 'live-operations',
      label: 'Vận hành trực tiếp',
      items: [
        {
          id: 'overview',
          label: 'Tổng quan cơ sở',
          href: base,
          icon: 'activity',
          exact: true,
        },
      ],
    },
    {
      id: 'resources-and-schedule',
      label: 'Tài nguyên và lịch',
      items: [
        {
          id: 'services',
          label: 'Danh mục dịch vụ',
          href: `${base}/services`,
          icon: 'briefcase',
        },
        {
          id: 'staff',
          label: 'Nhân sự',
          href: `${base}/staff`,
          icon: 'users',
        },
        {
          id: 'schedule',
          label: 'Lịch ca làm việc',
          href: `${base}/schedule`,
          icon: 'calendar',
        },
        {
          id: 'reception-points',
          label: 'Điểm tiếp đón',
          href: `${base}/reception-points`,
          icon: 'qrCode',
        },
      ],
    },
    {
      id: 'engagement-and-config',
      label: 'Tương tác và cấu hình',
      items: [
        {
          id: 'feedback',
          label: 'Đánh giá trải nghiệm',
          href: `${base}/feedback`,
          icon: 'messageSquare',
          disabled: true,
        },
        {
          id: 'notifications',
          label: 'Thông báo',
          href: `${base}/notifications`,
          icon: 'bell',
          disabled: true,
        },
        {
          id: 'widget',
          label: 'Tích hợp Widget',
          href: `${base}/widget`,
          icon: 'code',
        },
        {
          id: 'sso',
          label: 'Đăng nhập doanh nghiệp',
          href: `${base}/sso`,
          icon: 'shieldCheck',
        },
      ],
    },
  ];
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1);
  }
  return path;
}

/**
 * Determines whether a navigation item matches the active route pathname.
 */
export function isTenantAdminNavActive(pathname: string, item: TenantAdminNavItem): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(item.href);

  if (item.exact) {
    return current === target;
  }

  return current === target || current.startsWith(`${target}/`);
}
