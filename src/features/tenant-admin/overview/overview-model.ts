import { formatBackendTimestamp } from '@/lib/bff/timestamp';

import {
  ANALYTICS_DATE_RANGE_ERROR_CODE,
  ANALYTICS_INVALID_DATE_RANGE_MESSAGE,
  DASHBOARD_PRESETS,
  DASHBOARD_SSE_EVENT_TYPES,
  dashboardSseEventSchema,
  type DashboardPreset,
  type NoShowSeverity,
  type TenantDashboardOverview,
} from './overview.schema';

export type DashboardSeverity = 'GREEN' | 'YELLOW' | 'RED';

export const NO_SHOW_SEVERITY_LABELS: Record<NoShowSeverity, string> = {
  GREEN: 'Thấp',
  YELLOW: 'Trung bình',
  RED: 'Cao',
};

export const NO_SHOW_SEVERITY_TONES: Record<NoShowSeverity, string> = {
  GREEN: 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink',
  YELLOW: 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink',
  RED: 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink',
};

export const OVERTIME_SEVERITY_LABELS: Record<DashboardSeverity, string> = {
  GREEN: 'Bình thường',
  YELLOW: 'Cảnh báo',
  RED: 'Nghiêm trọng',
};

export const OVERTIME_SEVERITY_TONES: Record<DashboardSeverity, string> = {
  GREEN: 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink',
  YELLOW: 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink',
  RED: 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink',
};

const COUNT_FORMATTER = new Intl.NumberFormat('vi-VN');
const PERCENT_FORMATTER = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const CSAT_FORMATTER = new Intl.NumberFormat('vi-VN', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatCount(value: number | null | undefined): string {
  return isFiniteNumber(value) ? COUNT_FORMATTER.format(value) : '—';
}

export function formatPercent(value: number | null | undefined): string {
  return isFiniteNumber(value) ? `${PERCENT_FORMATTER.format(value)}%` : '—';
}

export function formatCsat(value: number | null | undefined): string {
  return isFiniteNumber(value) ? CSAT_FORMATTER.format(value) : '—';
}

export function formatServeMinutes(value: number | null | undefined): string {
  return isFiniteNumber(value) ? `${COUNT_FORMATTER.format(value)} phút` : '—';
}

export function formatDashboardTimestamp(value: string | null | undefined): string {
  if (!value) {
    return '—';
  }
  return formatBackendTimestamp(value) ?? '—';
}

export function normalizeSeverity(value: string | null | undefined): DashboardSeverity {
  if (value === 'GREEN' || value === 'YELLOW' || value === 'RED') {
    return value;
  }
  return 'YELLOW';
}

export interface DashboardSseProjection {
  eventType: string;
  overview: TenantDashboardOverview;
  occurredAt: string | null;
}

function isDashboardSseEventType(value: string): boolean {
  return DASHBOARD_SSE_EVENT_TYPES.some((eventType) => eventType === value);
}

/**
 * Projects one named Tenant Dashboard SSE frame into the KPI snapshot it carries.
 * Non-KPI events (such as `SESSION_REVOKED`), invalid payloads, platform frames,
 * and frames without a snapshot are ignored so the previous KPI state survives.
 */
export function projectDashboardSseEvent(
  eventName: string,
  payload: unknown
): DashboardSseProjection | null {
  if (!isDashboardSseEventType(eventName)) {
    return null;
  }

  const parsed = dashboardSseEventSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }

  const event = parsed.data;
  if (!isDashboardSseEventType(event.eventType)) {
    return null;
  }
  if (event.scope && event.scope !== 'TENANT') {
    return null;
  }
  if (!event.tenantOverview) {
    return null;
  }

  return {
    eventType: event.eventType,
    overview: event.tenantOverview,
    occurredAt: event.occurredAt ?? null,
  };
}

function isDashboardPreset(value: string): value is DashboardPreset {
  return DASHBOARD_PRESETS.some((preset) => preset === value);
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export interface AnalyticsQuery {
  preset: DashboardPreset;
  fromDate?: string;
  toDate?: string;
  serviceId?: string;
  staffId?: string;
}

export type AnalyticsQueryParseResult =
  | { ok: true; query: AnalyticsQuery }
  | {
      ok: false;
      errorCode: typeof ANALYTICS_DATE_RANGE_ERROR_CODE;
      message: string;
    };

function readOptionalFilter(params: URLSearchParams, key: string): string | undefined {
  const trimmed = params.get(key)?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Validates analytics query parameters for Tenant Administrator BFF routes.
 * Invalid or missing presets default to TODAY; `fromDate`/`toDate` apply only to
 * CUSTOM, and incomplete, malformed, or inverted CUSTOM ranges are rejected.
 */
export function parseAnalyticsQuery(params: URLSearchParams): AnalyticsQueryParseResult {
  const rawPreset = params.get('preset')?.trim() ?? '';
  const preset: DashboardPreset = isDashboardPreset(rawPreset) ? rawPreset : 'TODAY';
  const serviceId = readOptionalFilter(params, 'serviceId');
  const staffId = readOptionalFilter(params, 'staffId');

  if (preset !== 'CUSTOM') {
    return {
      ok: true,
      query: {
        preset,
        ...(serviceId ? { serviceId } : {}),
        ...(staffId ? { staffId } : {}),
      },
    };
  }

  const fromDate = params.get('fromDate')?.trim() ?? '';
  const toDate = params.get('toDate')?.trim() ?? '';
  if (
    !fromDate ||
    !toDate ||
    !isValidIsoDate(fromDate) ||
    !isValidIsoDate(toDate) ||
    fromDate > toDate
  ) {
    return {
      ok: false,
      errorCode: ANALYTICS_DATE_RANGE_ERROR_CODE,
      message: ANALYTICS_INVALID_DATE_RANGE_MESSAGE,
    };
  }

  return {
    ok: true,
    query: {
      preset,
      fromDate,
      toDate,
      ...(serviceId ? { serviceId } : {}),
      ...(staffId ? { staffId } : {}),
    },
  };
}
