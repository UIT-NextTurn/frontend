import { isValidIsoDate } from '@/features/tenant-admin/overview/overview-model';
import {
  DEFAULT_PAGE_SIZE,
  normalizePageNumber,
  normalizePageSize,
  type PageSize,
} from '@/lib/bff/pagination';
import { formatBackendTimestamp, type FormatBackendTimestampOptions } from '@/lib/bff/timestamp';

import { FEEDBACK_RATING_SCORES, type FeedbackRatingScore } from './feedback.schema';

export const FEEDBACK_DATE_RANGE_ERROR_MESSAGE =
  'Khoảng ngày không hợp lệ. Vui lòng chọn đủ cả ngày bắt đầu và ngày kết thúc, với ngày bắt đầu không sau ngày kết thúc.';
export const FEEDBACK_SUMMARY_ERROR_FALLBACK =
  'Không thể tải tổng hợp đánh giá trải nghiệm. Vui lòng thử lại.';
export const FEEDBACK_LIST_ERROR_FALLBACK =
  'Không thể tải danh sách đánh giá trải nghiệm. Vui lòng thử lại.';
export const FEEDBACK_EMPTY_MESSAGE = 'Chưa có đánh giá trải nghiệm phù hợp với bộ lọc hiện tại.';

export interface RawFeedbackUrlState {
  ratingScore: string | null;
  negativeOnly: string | null;
  serviceId: string | null;
  providerId: string | null;
  fromDate: string | null;
  toDate: string | null;
  page: string | null;
  size: string | null;
}

export interface FeedbackFilterState {
  ratingScore: FeedbackRatingScore | null;
  negativeOnly: boolean;
  serviceId: string | null;
  providerId: string | null;
  fromDate: string | null;
  toDate: string | null;
  page: number;
  size: PageSize;
}

export type FeedbackQuery = {
  ratingScore?: string;
  negativeOnly?: 'true';
  serviceId?: string;
  providerId?: string;
  fromDate?: string;
  toDate?: string;
};

export type FeedbackQueryParseResult =
  { ok: true; query: FeedbackQuery } | { ok: false; errorCode: 'SYS_006'; message: string };

const URL_KEYS: ReadonlyArray<keyof RawFeedbackUrlState> = [
  'ratingScore',
  'negativeOnly',
  'serviceId',
  'providerId',
  'fromDate',
  'toDate',
  'page',
  'size',
];

function normalizeOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeOptionalDate(value: string | null | undefined): string | null {
  const normalized = normalizeOptionalText(value);
  return normalized && isValidIsoDate(normalized) ? normalized : null;
}

function parseRatingScore(value: string | null | undefined): FeedbackRatingScore | null {
  const normalized = normalizeOptionalText(value);
  if (!normalized) {
    return null;
  }
  return FEEDBACK_RATING_SCORES.find((score) => String(score) === normalized) ?? null;
}

/**
 * Sanitizes raw `nuqs` URL values into the canonical feedback filter state.
 * Invalid rating scores, non-true negative flags, malformed dates, out-of-range
 * pages, and non-allowlisted page sizes fall back to defaults silently.
 */
export function parseFeedbackFilterState(raw: RawFeedbackUrlState): FeedbackFilterState {
  return {
    ratingScore: parseRatingScore(raw.ratingScore),
    negativeOnly: normalizeOptionalText(raw.negativeOnly) === 'true',
    serviceId: normalizeOptionalText(raw.serviceId),
    providerId: normalizeOptionalText(raw.providerId),
    fromDate: normalizeOptionalDate(raw.fromDate),
    toDate: normalizeOptionalDate(raw.toDate),
    page: normalizePageNumber(raw.page),
    size: normalizePageSize(raw.size),
  };
}

/**
 * Computes the partial `nuqs` update that clears defaults and replaces invalid
 * URL parameters with canonical values.
 */
export function buildFeedbackUrlPatch(
  raw: RawFeedbackUrlState,
  state: FeedbackFilterState
): Partial<RawFeedbackUrlState> {
  const desired: RawFeedbackUrlState = {
    ratingScore: state.ratingScore === null ? null : String(state.ratingScore),
    negativeOnly: state.negativeOnly ? 'true' : null,
    serviceId: state.serviceId,
    providerId: state.providerId,
    fromDate: state.fromDate,
    toDate: state.toDate,
    page: state.page === 1 ? null : String(state.page),
    size: state.size === DEFAULT_PAGE_SIZE ? null : String(state.size),
  };

  const patch: Partial<RawFeedbackUrlState> = {};
  for (const key of URL_KEYS) {
    if ((raw[key] ?? null) !== desired[key]) {
      patch[key] = desired[key];
    }
  }
  return patch;
}

/**
 * Returns the inline Vietnamese date-range error when only one date is
 * provided or `fromDate` is after `toDate`.
 */
export function getFeedbackDateRangeError(
  state: Pick<FeedbackFilterState, 'fromDate' | 'toDate'>
): string | null {
  const hasFrom = state.fromDate !== null;
  const hasTo = state.toDate !== null;
  if (!hasFrom && !hasTo) {
    return null;
  }
  if (hasFrom !== hasTo) {
    return FEEDBACK_DATE_RANGE_ERROR_MESSAGE;
  }
  if (state.fromDate !== null && state.toDate !== null && state.fromDate > state.toDate) {
    return FEEDBACK_DATE_RANGE_ERROR_MESSAGE;
  }
  return null;
}

type FeedbackFilterQueryInput = Pick<
  FeedbackFilterState,
  'ratingScore' | 'negativeOnly' | 'serviceId' | 'providerId' | 'fromDate' | 'toDate'
>;

/**
 * Serializes active feedback filters for both the summary and list BFF routes.
 */
export function buildFeedbackFilterQueryString(filters: FeedbackFilterQueryInput): string {
  const params = new URLSearchParams();
  if (filters.ratingScore !== null) {
    params.set('ratingScore', String(filters.ratingScore));
  }
  if (filters.negativeOnly) {
    params.set('negativeOnly', 'true');
  }
  if (filters.serviceId) {
    params.set('serviceId', filters.serviceId);
  }
  if (filters.providerId) {
    params.set('providerId', filters.providerId);
  }
  if (filters.fromDate) {
    params.set('fromDate', filters.fromDate);
  }
  if (filters.toDate) {
    params.set('toDate', filters.toDate);
  }
  return params.toString();
}

/**
 * Serializes the 1-based UI page and page size alongside active feedback filters.
 */
export function buildFeedbackListQueryString(filters: FeedbackFilterState): string {
  const params = new URLSearchParams(buildFeedbackFilterQueryString(filters));
  params.set('page', String(filters.page));
  params.set('size', String(filters.size));
  return params.toString();
}

/**
 * Validates and sanitizes tenant feedback BFF query parameters. Invalid
 * `ratingScore`, non-`true` `negativeOnly`, blank ids, paging, and sort keys are
 * dropped; one-sided, malformed, or inverted date ranges are rejected.
 */
export function parseFeedbackQuery(params: URLSearchParams): FeedbackQueryParseResult {
  const query: FeedbackQuery = {};

  const ratingScore = parseRatingScore(params.get('ratingScore'));
  if (ratingScore !== null) {
    query.ratingScore = String(ratingScore);
  }

  if (normalizeOptionalText(params.get('negativeOnly')) === 'true') {
    query.negativeOnly = 'true';
  }

  const serviceId = normalizeOptionalText(params.get('serviceId'));
  if (serviceId) {
    query.serviceId = serviceId;
  }

  const providerId = normalizeOptionalText(params.get('providerId'));
  if (providerId) {
    query.providerId = providerId;
  }

  const rawFrom = normalizeOptionalText(params.get('fromDate'));
  const rawTo = normalizeOptionalText(params.get('toDate'));
  if (rawFrom || rawTo) {
    if (
      !rawFrom ||
      !rawTo ||
      !isValidIsoDate(rawFrom) ||
      !isValidIsoDate(rawTo) ||
      rawFrom > rawTo
    ) {
      return {
        ok: false,
        errorCode: 'SYS_006',
        message: FEEDBACK_DATE_RANGE_ERROR_MESSAGE,
      };
    }
    query.fromDate = rawFrom;
    query.toDate = rawTo;
  }

  return { ok: true, query };
}

/**
 * Formats a backend offset-naive UTC timestamp in the browser local timezone
 * (or an explicit timezone passed by tests) via the TRK-01 parser.
 */
export function formatFeedbackTimestamp(
  value: string | null | undefined,
  options?: FormatBackendTimestampOptions
): string {
  if (!value) {
    return '—';
  }
  return formatBackendTimestamp(value, options) ?? '—';
}

/**
 * Sanitizes a feedback comment for safe plain-text rendering by stripping
 * script/style blocks, HTML tags, `javascript:` schemes, and inline event
 * handlers, then caps the result at the backend 500-character limit.
 */
export function sanitizeFeedbackComment(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/javascript:/gi, '')
    .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

/**
 * Extracts non-empty criteria tag labels from arbitrary `criteriaRatings` JSON.
 */
export function getCriteriaTags(
  criteriaRatings: Record<string, unknown> | null | undefined
): string[] {
  if (!criteriaRatings) {
    return [];
  }
  const tags: string[] = [];
  for (const [rawKey, value] of Object.entries(criteriaRatings)) {
    const key = rawKey.trim();
    if (key && value !== null && value !== undefined) {
      tags.push(key);
    }
  }
  return tags;
}
