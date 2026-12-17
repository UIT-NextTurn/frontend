import { parseBackendTimestamp } from '@/lib/bff/timestamp';

export type OverviewRangeDays = 7 | 30 | 90;

export const OVERVIEW_RANGE_OPTIONS: readonly OverviewRangeDays[] = [7, 30, 90] as const;
export const OVERVIEW_REFRESH_INTERVAL_SECONDS = 60;

export interface PlatformTrafficPoint {
  reportDate: string;
  ticketsIssued: number;
  ticketsCompleted: number;
  ticketsNoShow: number;
  activeTenants?: number;
  activeUsers?: number;
}

export interface PlatformOverviewData {
  generatedAt: string;
  activeTenants: number;
  suspendedTenants: number;
  pendingApprovalTenants: number;
  totalTenants: number;
  totalPlatformTicketsToday: number;
  completedTicketsToday: number;
  noShowTicketsToday: number;
  totalActiveUsers: number;
  trafficHistoryDays: number;
  trafficSeries: PlatformTrafficPoint[];
}

export interface FilledTicketSeriesPoint {
  reportDate: string;
  ticketsIssued: number;
  ticketsCompleted: number;
  ticketsNoShow: number;
}

export interface TenantStatusDonutSlice {
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REJECTED';
  label: string;
  count: number;
}

function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Zero-fills missing calendar days in the exact window ending at the
 * browser-local date of `generatedAt` backwards `days` days (ISS-009 §7).
 * Charts only the three ticket series (`ticketsIssued`, `ticketsCompleted`,
 * `ticketsNoShow`).
 */
export function fillPlatformTrafficSeries(
  series: readonly PlatformTrafficPoint[],
  generatedAt: string,
  days: OverviewRangeDays
): FilledTicketSeriesPoint[] {
  const parsedEnd = parseBackendTimestamp(generatedAt) ?? new Date(generatedAt);
  const anchor = Number.isNaN(parsedEnd.getTime()) ? new Date() : parsedEnd;
  const endLocal = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());

  const byDate = new Map<string, PlatformTrafficPoint>();
  for (const point of series) {
    if (point.reportDate) {
      byDate.set(point.reportDate.slice(0, 10), point);
    }
  }

  const filled: FilledTicketSeriesPoint[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dayDate = new Date(endLocal);
    dayDate.setDate(endLocal.getDate() - offset);
    const key = formatLocalDateKey(dayDate);
    const existing = byDate.get(key);
    filled.push({
      reportDate: key,
      ticketsIssued: existing?.ticketsIssued ?? 0,
      ticketsCompleted: existing?.ticketsCompleted ?? 0,
      ticketsNoShow: existing?.ticketsNoShow ?? 0,
    });
  }

  return filled;
}

/**
 * Computes the tenant status donut slices (`ACTIVE`, `PENDING_APPROVAL`,
 * `SUSPENDED`, plus derived `REJECTED`). Omits `REJECTED` when zero (ISS-009 §7).
 */
export function buildTenantStatusDonutSlices(
  overview: Pick<
    PlatformOverviewData,
    'totalTenants' | 'activeTenants' | 'pendingApprovalTenants' | 'suspendedTenants'
  >
): TenantStatusDonutSlice[] {
  const rejectedCount = Math.max(
    0,
    overview.totalTenants -
      overview.activeTenants -
      overview.suspendedTenants -
      overview.pendingApprovalTenants
  );

  const slices: TenantStatusDonutSlice[] = [
    { status: 'ACTIVE', label: 'Hoạt động', count: Math.max(0, overview.activeTenants) },
    {
      status: 'PENDING_APPROVAL',
      label: 'Chờ phê duyệt',
      count: Math.max(0, overview.pendingApprovalTenants),
    },
    { status: 'SUSPENDED', label: 'Tạm ngưng', count: Math.max(0, overview.suspendedTenants) },
  ];

  if (rejectedCount > 0) {
    slices.push({ status: 'REJECTED', label: 'Đã từ chối', count: rejectedCount });
  }

  return slices;
}
