import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import {
  buildTenantAdminNavGroups,
  isTenantAdminNavActive,
} from '@/features/tenant-admin/tenant-admin-nav';
import {
  TENANT_ADMIN_ROUTE_REGISTRY,
  type TenantAdminRouteEntry,
} from '@/features/tenant-admin/tenant-admin-route-registry';

const TENANT_APP_ROOT = join(process.cwd(), 'src', 'app', '[tenantSlug]', 'tenant');

function discoverLiveTenantRouteSegments(dir: string, root: string = dir): string[] {
  const segments: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      segments.push(...discoverLiveTenantRouteSegments(fullPath, root));
    } else if (entry.isFile() && entry.name === 'page.tsx') {
      const relDir = relative(root, dir);
      const normalizedSegment = relDir ? relDir.split(sep).join('/') : '';
      segments.push(normalizedSegment);
    }
  }

  return segments.sort();
}

function findRouteCoverageViolations(
  liveSegments: readonly string[],
  registry: readonly TenantAdminRouteEntry[]
): { missing: string[]; disabled: string[] } {
  const bySegment = new Map(registry.map((entry) => [entry.segment, entry]));
  const missing: string[] = [];
  const disabled: string[] = [];

  for (const segment of liveSegments) {
    const entry = bySegment.get(segment);
    if (!entry) {
      missing.push(segment);
    } else if (entry.disabled) {
      disabled.push(segment);
    }
  }

  return { missing, disabled };
}

describe('Tenant Admin shared navigation route registry contract', () => {
  it('registers every live page.tsx under src/app/[tenantSlug]/tenant/ as an enabled route', () => {
    const liveSegments = discoverLiveTenantRouteSegments(TENANT_APP_ROOT);

    expect(liveSegments).toEqual([
      '',
      'analytics',
      'feedback',
      'notifications',
      'reception-points',
      'schedule',
      'services',
      'sso',
      'staff',
      'widget',
    ]);

    const violations = findRouteCoverageViolations(liveSegments, TENANT_ADMIN_ROUTE_REGISTRY);
    expect(violations).toEqual({ missing: [], disabled: [] });

    const registeredSegments = TENANT_ADMIN_ROUTE_REGISTRY.map((entry) => entry.segment).sort();
    expect(registeredSegments).toEqual(liveSegments);

    const uniqueIds = new Set(TENANT_ADMIN_ROUTE_REGISTRY.map((entry) => entry.id));
    expect(uniqueIds.size).toBe(TENANT_ADMIN_ROUTE_REGISTRY.length);
  });

  it('catches omitted or disabled live routes in coverage checks', () => {
    const liveSegments = ['', 'analytics', 'feedback', 'new-module'];
    const partialRegistry: TenantAdminRouteEntry[] = [
      ...TENANT_ADMIN_ROUTE_REGISTRY.filter((entry) => entry.segment !== 'analytics').map(
        (entry) => (entry.segment === 'feedback' ? { ...entry, disabled: true } : entry)
      ),
    ];

    expect(findRouteCoverageViolations(liveSegments, partialRegistry)).toEqual({
      missing: ['analytics', 'new-module'],
      disabled: ['feedback'],
    });
  });

  it('builds the three canonical sidebar groups with analytics, feedback, and notifications enabled', () => {
    const groups = buildTenantAdminNavGroups('pk-alpha');

    expect(groups.map((group) => ({ id: group.id, label: group.label }))).toEqual([
      { id: 'live-operations', label: 'Vận hành trực tiếp' },
      { id: 'resources-and-schedule', label: 'Tài nguyên và lịch' },
      { id: 'engagement-and-config', label: 'Tương tác và cấu hình' },
    ]);

    expect(groups[0].items.map((item) => item.id)).toEqual(['overview', 'analytics']);
    expect(groups[1].items.map((item) => item.id)).toEqual([
      'services',
      'staff',
      'schedule',
      'reception-points',
    ]);
    expect(groups[2].items.map((item) => item.id)).toEqual([
      'feedback',
      'notifications',
      'widget',
      'sso',
    ]);

    const allItems = groups.flatMap((group) => group.items);
    expect(allItems.every((item) => !item.disabled)).toBe(true);
    expect(allItems.find((item) => item.id === 'analytics')).toMatchObject({
      label: 'Phân tích và báo cáo',
      href: '/pk-alpha/tenant/analytics',
      icon: 'barChart',
      exact: false,
    });
    expect(allItems.find((item) => item.id === 'feedback')).toMatchObject({
      label: 'Đánh giá trải nghiệm',
      href: '/pk-alpha/tenant/feedback',
      icon: 'messageSquare',
    });
    expect(allItems.find((item) => item.id === 'notifications')).toMatchObject({
      label: 'Thông báo',
      href: '/pk-alpha/tenant/notifications',
      icon: 'bell',
    });
  });

  it('keeps exact-match active logic on overview and prefix matching on child routes', () => {
    const items = buildTenantAdminNavGroups('pk-alpha').flatMap((group) => group.items);
    const overview = items.find((item) => item.id === 'overview')!;
    const analytics = items.find((item) => item.id === 'analytics')!;
    const feedback = items.find((item) => item.id === 'feedback')!;
    const notifications = items.find((item) => item.id === 'notifications')!;

    expect(isTenantAdminNavActive('/pk-alpha/tenant', overview)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/', overview)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/analytics', overview)).toBe(false);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/feedback', overview)).toBe(false);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/notifications', overview)).toBe(false);

    expect(isTenantAdminNavActive('/pk-alpha/tenant/analytics', analytics)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/analytics/export', analytics)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/feedback', feedback)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/notifications', notifications)).toBe(true);
    expect(isTenantAdminNavActive('/pk-alpha/tenant/notifications/logs', notifications)).toBe(true);
  });
});
