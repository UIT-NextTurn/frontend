import {
  ANALYTICS_INVALID_DATE_RANGE_MESSAGE,
  DASHBOARD_PRESETS,
  type DashboardPreset,
} from '@/features/tenant-admin/overview/overview.schema';
import { isValidIsoDate } from '@/features/tenant-admin/overview/overview-model';
import {
  buildUrlStatePatch,
  normalizeOptionalText,
} from '@/features/tenant-admin/shared/tenant-admin-helpers';

import type {
  HourlyServeTrendPoint,
  StaffLeaderboardRow,
} from '@/features/tenant-admin/overview/overview.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';

import {
  ANALYTICS_TABS,
  type AnalyticsExportFormat,
  type AnalyticsTab,
  type HourlyTrafficPoint,
} from './analytics.schema';

export interface RawAnalyticsUrlState {
  tab: string | null;
  preset: string | null;
  fromDate: string | null;
  toDate: string | null;
  serviceId: string | null;
  staffId: string | null;
}

export interface AnalyticsFilterState {
  tab: AnalyticsTab;
  preset: DashboardPreset;
  fromDate: string | null;
  toDate: string | null;
  serviceId: string | null;
  staffId: string | null;
}

export interface AnalyticsExportError {
  kind: 'date-range' | 'xlsx' | 'retry';
  message: string;
}

export const EXPORT_RETRY_MESSAGE = 'Không thể xuất báo cáo. Vui lòng thử lại.';
export const EXPORT_XLSX_FALLBACK_MESSAGE =
  'Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.';
export const PERFORMANCE_ERROR_FALLBACK =
  'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.';
export const FEEDBACK_TRENDS_ERROR_FALLBACK =
  'Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.';

export const ANALYTICS_TAB_LABELS: Record<AnalyticsTab, string> = {
  cancellations: 'Hủy lịch và vắng mặt',
  performance: 'Hiệu suất dịch vụ và nhân sự',
  feedback: 'Xu hướng hài lòng',
};

export const ANALYTICS_PRESET_LABELS: Record<DashboardPreset, string> = {
  TODAY: 'Hôm nay',
  LAST_7_DAYS: '7 ngày qua',
  THIS_MONTH: 'Tháng này',
  LAST_30_DAYS: '30 ngày qua',
  CUSTOM: 'Tùy chọn',
};

export const STAFF_FILTER_DUAL_MATCH_HELPER =
  'Lọc theo Điểm phục vụ hoặc Nhân viên quầy (nền tảng khớp cả hai).';
export const STAFF_FILTER_FEEDBACK_HELPER = 'Lọc theo Điểm phục vụ được đánh giá.';

const MAX_FILENAME_LENGTH = 120;
const DEFAULT_FILENAME_EXTENSION_LIMIT = 10;
const URL_KEYS: ReadonlyArray<keyof RawAnalyticsUrlState> = [
  'tab',
  'preset',
  'fromDate',
  'toDate',
  'serviceId',
  'staffId',
];

export function isAnalyticsTab(value: string | null | undefined): value is AnalyticsTab {
  return typeof value === 'string' && ANALYTICS_TABS.some((tab) => tab === value);
}

export function isAnalyticsPreset(value: string | null | undefined): value is DashboardPreset {
  return typeof value === 'string' && DASHBOARD_PRESETS.some((preset) => preset === value);
}

function normalizeOptionalDate(value: string | null | undefined): string | null {
  const normalized = normalizeOptionalText(value);
  return normalized && isValidIsoDate(normalized) ? normalized : null;
}

/**
 * Sanitizes raw `nuqs` URL values into the canonical analytics filter state.
 * Invalid enums and malformed dates silently fall back to defaults/cleared values.
 */
export function parseAnalyticsFilterState(raw: RawAnalyticsUrlState): AnalyticsFilterState {
  const tabValue = raw.tab?.trim();
  const tab: AnalyticsTab = isAnalyticsTab(tabValue) ? tabValue : 'cancellations';

  const presetValue = raw.preset?.trim();
  const preset: DashboardPreset = isAnalyticsPreset(presetValue) ? presetValue : 'TODAY';

  const parsedFromDate = normalizeOptionalDate(raw.fromDate);
  const parsedToDate = normalizeOptionalDate(raw.toDate);
  const isCustom = preset === 'CUSTOM';

  return {
    tab,
    preset,
    fromDate: isCustom ? parsedFromDate : null,
    toDate: isCustom ? parsedToDate : null,
    serviceId: normalizeOptionalText(raw.serviceId),
    staffId: normalizeOptionalText(raw.staffId),
  };
}

/**
 * Computes the partial `nuqs` update needed to replace the URL with canonical
 * values, clearing defaults and silently dropping invalid parameters.
 */
export function buildAnalyticsUrlPatch(
  raw: RawAnalyticsUrlState,
  state: AnalyticsFilterState
): Partial<RawAnalyticsUrlState> {
  const desired: RawAnalyticsUrlState = {
    tab: state.tab === 'cancellations' ? null : state.tab,
    preset: state.preset === 'TODAY' ? null : state.preset,
    fromDate: state.fromDate,
    toDate: state.toDate,
    serviceId: state.serviceId,
    staffId: state.staffId,
  };

  return buildUrlStatePatch(URL_KEYS, raw, desired);
}

/**
 * Returns the staff filter ID when compatible with the active analytics tab,
 * or `null` when the `feedback` tab is active and the matched staff member is
 * not a Service Point (`role === 'SERVICE_POINT'`).
 */
export function sanitizeStaffIdForAnalyticsTab(
  staffId: string | null | undefined,
  tab: AnalyticsTab,
  staffList: ReadonlyArray<Pick<StaffItem, 'id' | 'role'>> | undefined
): string | null {
  const normalizedStaffId = normalizeOptionalText(staffId);
  if (!normalizedStaffId || tab !== 'feedback' || !staffList) {
    return normalizedStaffId;
  }
  const matchedStaff = staffList.find((item) => item.id === normalizedStaffId);
  if (matchedStaff && matchedStaff.role !== 'SERVICE_POINT') {
    return null;
  }
  return normalizedStaffId;
}

/**
 * Returns the inline CUSTOM date-range validation message, or null when valid.
 */
export function getCustomDateRangeError(state: AnalyticsFilterState): string | null {
  if (state.preset !== 'CUSTOM') {
    return null;
  }
  if (!state.fromDate || !state.toDate || state.fromDate > state.toDate) {
    return ANALYTICS_INVALID_DATE_RANGE_MESSAGE;
  }
  return null;
}

/**
 * Builds the query string used by analytics BFF JSON routes and the export route.
 */
export function buildAnalyticsQueryString(
  filters: Pick<AnalyticsFilterState, 'preset' | 'fromDate' | 'toDate' | 'serviceId' | 'staffId'>,
  format?: AnalyticsExportFormat
): string {
  const params = new URLSearchParams();
  if (format) {
    params.set('format', format);
  }
  params.set('preset', filters.preset);
  if (filters.preset === 'CUSTOM') {
    if (filters.fromDate) {
      params.set('fromDate', filters.fromDate);
    }
    if (filters.toDate) {
      params.set('toDate', filters.toDate);
    }
  }
  if (filters.serviceId) {
    params.set('serviceId', filters.serviceId);
  }
  if (filters.staffId) {
    params.set('staffId', filters.staffId);
  }
  return params.toString();
}

export function parseAnalyticsExportFormat(
  value: string | null | undefined
): AnalyticsExportFormat {
  const normalized = value?.trim().toUpperCase();
  return normalized === 'XLSX' ? 'XLSX' : 'CSV';
}

interface HourSlotPoint {
  hourSlot: number;
}

/**
 * Zero-fills missing `hourSlot` values 0..23 with `makeEmpty(hour)` so 24-hour
 * charts always render all 24 buckets in ascending order.
 */
export function zeroFillHours<T extends HourSlotPoint>(
  points: ReadonlyArray<T>,
  makeEmpty: (hour: number) => T
): T[] {
  const byHour = new Map<number, T>();
  for (const point of points) {
    if (Number.isInteger(point.hourSlot) && point.hourSlot >= 0 && point.hourSlot <= 23) {
      byHour.set(point.hourSlot, point);
    }
  }

  return Array.from({ length: 24 }, (item, hour) => {
    void item;
    return byHour.get(hour) ?? makeEmpty(hour);
  });
}

/**
 * Zero-fills missing `hourSlot` values 0..23 so hour charts always render all 24 buckets.
 */
export function zeroFillHourlyBreakdown(
  points: ReadonlyArray<HourlyTrafficPoint>
): HourlyTrafficPoint[] {
  return zeroFillHours(points, (hour) => ({
    hourSlot: hour,
    totalTickets: 0,
    completedTickets: 0,
    noShowTickets: 0,
    avgWaitMinutes: 0,
  }));
}

/**
 * Zero-fills missing `hourSlot` values 0..23 so hourly serve trend charts always
 * render all 24 buckets.
 */
export function zeroFillHourlyServeTrend(
  points: ReadonlyArray<HourlyServeTrendPoint>
): HourlyServeTrendPoint[] {
  return zeroFillHours(points, (hour) => ({
    hourSlot: hour,
    completedCount: 0,
    avgServeMinutes: 0,
    avgWaitMinutes: 0,
  }));
}

function compareStaffCodeAsc(left: StaffLeaderboardRow, right: StaffLeaderboardRow): number {
  const leftCode = left.staffCode?.trim() ?? '';
  const rightCode = right.staffCode?.trim() ?? '';
  if (leftCode < rightCode) {
    return -1;
  }
  if (leftCode > rightCode) {
    return 1;
  }
  return 0;
}

function comparePositiveFeedbackRateDesc(
  left: StaffLeaderboardRow,
  right: StaffLeaderboardRow
): number {
  const leftRate = left.positiveFeedbackRate;
  const rightRate = right.positiveFeedbackRate;
  if (leftRate === null || leftRate === undefined) {
    return rightRate === null || rightRate === undefined ? 0 : 1;
  }
  if (rightRate === null || rightRate === undefined) {
    return -1;
  }
  return rightRate - leftRate;
}

/**
 * Sorts `staffLeaderboard` client-side to fix the verified backend inverted
 * comparator: `servedCount` descending, then `positiveFeedbackRate` descending
 * with null/undefined last, then `staffCode` ascending. Zero-served rows stay
 * at the bottom.
 */
export function sortStaffLeaderboard(
  rows: ReadonlyArray<StaffLeaderboardRow>
): StaffLeaderboardRow[] {
  return [...rows].sort((left, right) => {
    if (right.servedCount !== left.servedCount) {
      return right.servedCount - left.servedCount;
    }
    const rateComparison = comparePositiveFeedbackRateDesc(left, right);
    if (rateComparison !== 0) {
      return rateComparison;
    }
    return compareStaffCodeAsc(left, right);
  });
}

export const RATING_STARS = [1, 2, 3, 4, 5] as const;
export type RatingStar = (typeof RATING_STARS)[number];
export type NormalizedRatingDistribution = Record<RatingStar, number>;

/**
 * Normalizes backend `ratingDistribution` string keys `"1"` through `"5"` into
 * non-negative integer counts, defaulting absent or malformed keys to 0.
 */
export function normalizeRatingDistribution(
  distribution: Record<string, number> | null | undefined
): NormalizedRatingDistribution {
  const normalized: NormalizedRatingDistribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  if (!distribution) {
    return normalized;
  }
  for (const star of RATING_STARS) {
    const value = distribution[String(star)];
    normalized[star] =
      typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  }
  return normalized;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(
    date.getUTCDate()
  ).padStart(2, '0')}`;
}

/**
 * Resolves the concrete date range for a preset so export filename fallbacks
 * always carry deterministic `fromDate` and `toDate` values.
 */
export function resolveAnalyticsDateRange(
  filters: {
    preset: DashboardPreset;
    fromDate?: string | null;
    toDate?: string | null;
  },
  todayIso: string
): { fromDate: string; toDate: string } {
  switch (filters.preset) {
    case 'CUSTOM':
      return {
        fromDate: filters.fromDate ?? todayIso,
        toDate: filters.toDate ?? todayIso,
      };
    case 'LAST_7_DAYS':
      return { fromDate: shiftIsoDate(todayIso, -6), toDate: todayIso };
    case 'THIS_MONTH':
      return { fromDate: `${todayIso.slice(0, 7)}-01`, toDate: todayIso };
    case 'LAST_30_DAYS':
      return { fromDate: shiftIsoDate(todayIso, -29), toDate: todayIso };
    case 'TODAY':
    default:
      return { fromDate: todayIso, toDate: todayIso };
  }
}

function stripQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function unescapeQuotedValue(value: string): string {
  return value.replace(/\\(.)/g, '$1');
}

/**
 * Extracts the filename token from an upstream `Content-Disposition` header.
 */
export function extractContentDispositionFilename(
  header: string | null | undefined
): string | null {
  if (!header) {
    return null;
  }

  const encodedMatch = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  if (encodedMatch?.[1]) {
    const encodedValue = stripQuotes(encodedMatch[1].trim());
    try {
      return decodeURIComponent(encodedValue);
    } catch {
      return encodedValue;
    }
  }

  const plainMatch = /filename\s*=\s*(?:"((?:\\.|[^"])*)"|([^;]+))/i.exec(header);
  const rawValue = plainMatch?.[1] ?? plainMatch?.[2];
  if (!rawValue) {
    return null;
  }
  return unescapeQuotedValue(rawValue.trim().replace(/^"|"$/g, ''));
}

function capFilenameLength(filename: string): string {
  if (filename.length <= MAX_FILENAME_LENGTH) {
    return filename;
  }

  const lastDot = filename.lastIndexOf('.');
  const extensionLength = filename.length - lastDot;
  const extension =
    lastDot > 0 && extensionLength <= DEFAULT_FILENAME_EXTENSION_LIMIT
      ? filename.slice(lastDot)
      : '';
  const baseLimit = MAX_FILENAME_LENGTH - extension.length;
  return `${filename.slice(0, baseLimit)}${extension}`;
}

/**
 * Sanitizes a report filename to `[A-Za-z0-9._-]`, strips path segments, collapses
 * dot runs, and caps the result at 120 characters while preserving its extension.
 */
export function sanitizeReportFilename(raw: string): string | null {
  const baseName = raw.trim().replace(/\\/g, '/').split('/').pop()?.trim() ?? '';
  if (!baseName) {
    return null;
  }

  const safe = baseName
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .replace(/\.+$/, '');
  if (!safe || !/[A-Za-z0-9]/.test(safe)) {
    return null;
  }
  return capFilenameLength(safe);
}

export interface ResolveReportFilenameInput {
  upstreamContentDisposition: string | null | undefined;
  tenantCode: string;
  fromDate: string;
  toDate: string;
  format: AnalyticsExportFormat;
}

/**
 * Chooses the BFF attachment filename: sanitized upstream filename when usable,
 * otherwise `nextturn-report-<tenantCode>-<fromDate>_to_<toDate>.<csv|xlsx>`.
 */
export function resolveReportFilename(input: ResolveReportFilenameInput): string {
  const upstreamFilename = extractContentDispositionFilename(input.upstreamContentDisposition);
  const sanitizedUpstream = upstreamFilename ? sanitizeReportFilename(upstreamFilename) : null;
  if (sanitizedUpstream) {
    return sanitizedUpstream;
  }

  const extension = input.format === 'XLSX' ? 'xlsx' : 'csv';
  const tenantCode = sanitizeReportFilename(input.tenantCode) ?? 'tenant';
  const fromDate = sanitizeReportFilename(input.fromDate) ?? 'unknown';
  const toDate = sanitizeReportFilename(input.toDate) ?? 'unknown';
  const fallback = `nextturn-report-${tenantCode}-${fromDate}_to_${toDate}.${extension}`;
  return capFilenameLength(fallback.replace(/[^A-Za-z0-9._-]/g, '_'));
}

export function mapExportError(status: number, errorCode?: string): AnalyticsExportError {
  if (errorCode === 'DASH_001') {
    return { kind: 'date-range', message: ANALYTICS_INVALID_DATE_RANGE_MESSAGE };
  }
  if (errorCode === 'DASH_003') {
    return { kind: 'xlsx', message: EXPORT_XLSX_FALLBACK_MESSAGE };
  }
  return { kind: 'retry', message: EXPORT_RETRY_MESSAGE };
}

export function readExportErrorCode(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null || !('errorCode' in payload)) {
    return undefined;
  }
  const { errorCode } = payload;
  return typeof errorCode === 'string' ? errorCode : undefined;
}
