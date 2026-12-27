import { ANALYTICS_INVALID_DATE_RANGE_MESSAGE } from '@/features/tenant-admin/overview/overview.schema';

import {
  EXPORT_RETRY_MESSAGE,
  FEEDBACK_TRENDS_ERROR_FALLBACK,
  PERFORMANCE_ERROR_FALLBACK,
  buildAnalyticsQueryString,
  buildAnalyticsUrlPatch,
  extractContentDispositionFilename,
  getCustomDateRangeError,
  mapExportError,
  normalizeRatingDistribution,
  parseAnalyticsExportFormat,
  parseAnalyticsFilterState,
  readExportErrorCode,
  resolveAnalyticsDateRange,
  resolveReportFilename,
  sanitizeReportFilename,
  sanitizeStaffIdForAnalyticsTab,
  sortStaffLeaderboard,
  zeroFillHourlyBreakdown,
  zeroFillHourlyServeTrend,
  zeroFillHours,
  type RawAnalyticsUrlState,
} from './analytics-model';

const EMPTY_RAW: RawAnalyticsUrlState = {
  tab: null,
  preset: null,
  fromDate: null,
  toDate: null,
  serviceId: null,
  staffId: null,
};

describe('analytics URL state sanitization', () => {
  it('defaults empty URL state to cancellations and TODAY with cleared filters', () => {
    expect(parseAnalyticsFilterState(EMPTY_RAW)).toEqual({
      tab: 'cancellations',
      preset: 'TODAY',
      fromDate: null,
      toDate: null,
      serviceId: null,
      staffId: null,
    });
  });

  it('sanitizes invalid tabs, presets, and dates silently while trimming filters', () => {
    expect(
      parseAnalyticsFilterState({
        tab: 'bogus',
        preset: 'YESTERDAY',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        serviceId: '  svc-1  ',
        staffId: '   ',
      })
    ).toEqual({
      tab: 'cancellations',
      preset: 'TODAY',
      fromDate: null,
      toDate: null,
      serviceId: 'svc-1',
      staffId: null,
    });
  });

  it('keeps a complete valid CUSTOM range and all supported tabs', () => {
    expect(
      parseAnalyticsFilterState({
        tab: 'feedback',
        preset: 'CUSTOM',
        fromDate: ' 2026-12-01 ',
        toDate: ' 2026-12-31 ',
        serviceId: 'svc-1',
        staffId: 'staff-2',
      })
    ).toEqual({
      tab: 'feedback',
      preset: 'CUSTOM',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      serviceId: 'svc-1',
      staffId: 'staff-2',
    });
  });

  it('drops fromDate and toDate outside CUSTOM and clears malformed calendar dates', () => {
    expect(
      parseAnalyticsFilterState({
        ...EMPTY_RAW,
        preset: 'LAST_7_DAYS',
        fromDate: '2026-12-01',
        toDate: '2026-12-07',
      })
    ).toMatchObject({ preset: 'LAST_7_DAYS', fromDate: null, toDate: null });

    expect(
      parseAnalyticsFilterState({
        ...EMPTY_RAW,
        preset: 'CUSTOM',
        fromDate: '2026-02-30',
        toDate: '2026-13-01',
      })
    ).toMatchObject({ preset: 'CUSTOM', fromDate: null, toDate: null });
  });

  it('builds a canonical URL patch that clears defaults and invalid values', () => {
    const raw: RawAnalyticsUrlState = {
      tab: 'bogus',
      preset: 'BOGUS',
      fromDate: '2026-12-01',
      toDate: null,
      serviceId: ' svc-1 ',
      staffId: null,
    };
    const state = parseAnalyticsFilterState(raw);
    expect(buildAnalyticsUrlPatch(raw, state)).toEqual({
      tab: null,
      preset: null,
      fromDate: null,
      serviceId: 'svc-1',
    });

    const canonical: RawAnalyticsUrlState = {
      tab: 'performance',
      preset: 'LAST_30_DAYS',
      fromDate: null,
      toDate: null,
      serviceId: 'svc-1',
      staffId: 'staff-2',
    };
    expect(buildAnalyticsUrlPatch(canonical, parseAnalyticsFilterState(canonical))).toEqual({});

    const explicitDefaults: RawAnalyticsUrlState = {
      tab: 'cancellations',
      preset: 'TODAY',
      fromDate: null,
      toDate: null,
      serviceId: null,
      staffId: null,
    };
    expect(
      buildAnalyticsUrlPatch(explicitDefaults, parseAnalyticsFilterState(explicitDefaults))
    ).toEqual({
      tab: null,
      preset: null,
    });
  });

  it('validates CUSTOM ranges for missing dates and inverted ranges', () => {
    const base = parseAnalyticsFilterState(EMPTY_RAW);

    expect(getCustomDateRangeError(base)).toBeNull();
    expect(
      getCustomDateRangeError({ ...base, preset: 'CUSTOM', fromDate: '2026-12-01', toDate: null })
    ).toBe(ANALYTICS_INVALID_DATE_RANGE_MESSAGE);
    expect(
      getCustomDateRangeError({ ...base, preset: 'CUSTOM', fromDate: null, toDate: '2026-12-01' })
    ).toBe(ANALYTICS_INVALID_DATE_RANGE_MESSAGE);
    expect(
      getCustomDateRangeError({
        ...base,
        preset: 'CUSTOM',
        fromDate: '2026-12-08',
        toDate: '2026-12-07',
      })
    ).toBe(ANALYTICS_INVALID_DATE_RANGE_MESSAGE);
    expect(
      getCustomDateRangeError({
        ...base,
        preset: 'CUSTOM',
        fromDate: '2026-12-05',
        toDate: '2026-12-05',
      })
    ).toBeNull();
  });

  it('sanitizes staffId for the active analytics tab based on loaded staff roles', () => {
    const staffList = [
      { id: 'staff-sp', role: 'SERVICE_POINT' as const },
      { id: 'staff-counter', role: 'COUNTER' as const },
      { id: 'staff-admin', role: 'ADMIN' as const },
    ];

    // Feedback tab keeps Service Point ('SERVICE_POINT') and clears COUNTER / ADMIN
    expect(sanitizeStaffIdForAnalyticsTab('staff-sp', 'feedback', staffList)).toBe('staff-sp');
    expect(sanitizeStaffIdForAnalyticsTab('staff-counter', 'feedback', staffList)).toBeNull();
    expect(sanitizeStaffIdForAnalyticsTab('staff-admin', 'feedback', staffList)).toBeNull();

    // Empty and null IDs always normalize to null
    expect(sanitizeStaffIdForAnalyticsTab(null, 'feedback', staffList)).toBeNull();
    expect(sanitizeStaffIdForAnalyticsTab(undefined, 'feedback', staffList)).toBeNull();
    expect(sanitizeStaffIdForAnalyticsTab('', 'feedback', staffList)).toBeNull();
    expect(sanitizeStaffIdForAnalyticsTab('   ', 'cancellations', staffList)).toBeNull();

    // Non-feedback tabs accept all staff roles
    expect(sanitizeStaffIdForAnalyticsTab('staff-sp', 'cancellations', staffList)).toBe('staff-sp');
    expect(sanitizeStaffIdForAnalyticsTab('staff-counter', 'cancellations', staffList)).toBe(
      'staff-counter'
    );
    expect(sanitizeStaffIdForAnalyticsTab('staff-admin', 'performance', staffList)).toBe(
      'staff-admin'
    );

    // Unloaded staff list or unmatched ID preserves staffId unchanged
    expect(sanitizeStaffIdForAnalyticsTab('staff-counter', 'feedback', undefined)).toBe(
      'staff-counter'
    );
    expect(sanitizeStaffIdForAnalyticsTab('staff-unknown', 'feedback', staffList)).toBe(
      'staff-unknown'
    );
  });
});

describe('analytics query serialization', () => {
  const base = parseAnalyticsFilterState(EMPTY_RAW);

  it('serializes preset and filters without dates outside CUSTOM', () => {
    expect(
      buildAnalyticsQueryString({
        ...base,
        preset: 'LAST_7_DAYS',
        fromDate: '2026-12-01',
        toDate: '2026-12-07',
        serviceId: 'svc-1',
        staffId: 'staff-2',
      })
    ).toBe('preset=LAST_7_DAYS&serviceId=svc-1&staffId=staff-2');
  });

  it('serializes complete CUSTOM dates and optional export format first', () => {
    const params = buildAnalyticsQueryString(
      {
        ...base,
        preset: 'CUSTOM',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      },
      'XLSX'
    );
    expect(params).toBe('format=XLSX&preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31');
  });

  it('parses export formats case-insensitively and defaults invalid values to CSV', () => {
    expect(parseAnalyticsExportFormat('xlsx')).toBe('XLSX');
    expect(parseAnalyticsExportFormat('XLSX')).toBe('XLSX');
    expect(parseAnalyticsExportFormat('CSV')).toBe('CSV');
    expect(parseAnalyticsExportFormat('PDF')).toBe('CSV');
    expect(parseAnalyticsExportFormat(null)).toBe('CSV');
  });
});

describe('hourly zero-fill and preset date ranges', () => {
  it('zero-fills missing hour slots 0..23 with the generic helper and keeps supplied points', () => {
    const result = zeroFillHours(
      [
        { hourSlot: 9, label: 'nine' },
        { hourSlot: 25, label: 'ignored' },
      ],
      (hour) => ({ hourSlot: hour, label: 'empty' })
    );

    expect(result).toHaveLength(24);
    expect(result[0]).toEqual({ hourSlot: 0, label: 'empty' });
    expect(result[9]).toEqual({ hourSlot: 9, label: 'nine' });
    expect(result[23]).toEqual({ hourSlot: 23, label: 'empty' });
  });

  it('zero-fills missing hour slots 0..23 in ascending order and drops out-of-range slots', () => {
    const result = zeroFillHourlyBreakdown([
      { hourSlot: 9, totalTickets: 4, completedTickets: 3, noShowTickets: 1, avgWaitMinutes: 6.5 },
      { hourSlot: 24, totalTickets: 9, completedTickets: 9, noShowTickets: 0, avgWaitMinutes: 1 },
      { hourSlot: -1, totalTickets: 5, completedTickets: 5, noShowTickets: 0, avgWaitMinutes: 1 },
    ]);

    expect(result).toHaveLength(24);
    expect(result.map((point) => point.hourSlot)).toEqual(
      Array.from({ length: 24 }, (item, hour) => {
        void item;
        return hour;
      })
    );
    expect(result[9]).toEqual({
      hourSlot: 9,
      totalTickets: 4,
      completedTickets: 3,
      noShowTickets: 1,
      avgWaitMinutes: 6.5,
    });
    expect(result[0]).toEqual({
      hourSlot: 0,
      totalTickets: 0,
      completedTickets: 0,
      noShowTickets: 0,
      avgWaitMinutes: 0,
    });
    expect(result[23].totalTickets).toBe(0);
  });

  it.each([
    {
      preset: 'TODAY' as const,
      expected: { fromDate: '2026-12-20', toDate: '2026-12-20' },
    },
    {
      preset: 'LAST_7_DAYS' as const,
      expected: { fromDate: '2026-12-14', toDate: '2026-12-20' },
    },
    {
      preset: 'THIS_MONTH' as const,
      expected: { fromDate: '2026-12-01', toDate: '2026-12-20' },
    },
    {
      preset: 'LAST_30_DAYS' as const,
      expected: { fromDate: '2026-11-21', toDate: '2026-12-20' },
    },
  ])('resolves the $preset fallback date range', ({ preset, expected }) => {
    expect(
      resolveAnalyticsDateRange(
        {
          preset,
          fromDate: preset === 'TODAY' ? null : '2026-12-01',
          toDate: preset === 'TODAY' ? null : '2026-12-02',
        },
        '2026-12-20'
      )
    ).toEqual(expected);
  });

  it('uses explicit CUSTOM dates for the fallback range', () => {
    expect(
      resolveAnalyticsDateRange(
        { preset: 'CUSTOM', fromDate: '2026-12-01', toDate: '2026-12-31' },
        '2026-12-20'
      )
    ).toEqual({ fromDate: '2026-12-01', toDate: '2026-12-31' });
  });
});

describe('export filename sanitization and fallback', () => {
  it('extracts quoted, unquoted, and RFC 5987 filenames from Content-Disposition', () => {
    expect(extractContentDispositionFilename('attachment; filename="nextturn-report-a.csv"')).toBe(
      'nextturn-report-a.csv'
    );
    expect(extractContentDispositionFilename('attachment; filename=report.xlsx')).toBe(
      'report.xlsx'
    );
    expect(
      extractContentDispositionFilename("attachment; filename*=UTF-8''b%C3%A1o%20c%C3%A1o.csv")
    ).toBe('báo cáo.csv');
    expect(extractContentDispositionFilename('attachment')).toBeNull();
    expect(extractContentDispositionFilename(null)).toBeNull();
    expect(extractContentDispositionFilename("attachment; filename*=UTF-8''%E0%A4%A.csv")).toBe(
      '%E0%A4%A.csv'
    );
  });

  it('sanitizes filenames to [A-Za-z0-9._-] and strips path segments', () => {
    expect(sanitizeReportFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeReportFilename('Báo cáo; tháng 12.xlsx')).toBe('B_o_c_o__th_ng_12.xlsx');
    expect(sanitizeReportFilename('..')).toBeNull();
    expect(sanitizeReportFilename('   ')).toBeNull();
    expect(sanitizeReportFilename('report..csv')).toBe('report.csv');
  });

  it('caps sanitized filenames at 120 characters while preserving the extension', () => {
    const longName = `${'a'.repeat(140)}.xlsx`;
    const sanitized = sanitizeReportFilename(longName);
    expect(sanitized).not.toBeNull();
    expect(sanitized?.length).toBe(120);
    expect(sanitized?.endsWith('.xlsx')).toBe(true);
  });

  it('prefers a sanitized upstream filename and falls back to the tenant report name', () => {
    expect(
      resolveReportFilename({
        upstreamContentDisposition: 'attachment; filename="Báo cáo tháng 12.xlsx"',
        tenantCode: 'pk-alpha',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        format: 'XLSX',
      })
    ).toBe('B_o_c_o_th_ng_12.xlsx');

    expect(
      resolveReportFilename({
        upstreamContentDisposition: null,
        tenantCode: 'pk-alpha',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        format: 'CSV',
      })
    ).toBe('nextturn-report-pk-alpha-2026-12-01_to_2026-12-31.csv');

    expect(
      resolveReportFilename({
        upstreamContentDisposition: 'attachment; filename=".."',
        tenantCode: 'pk-alpha',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        format: 'XLSX',
      })
    ).toBe('nextturn-report-pk-alpha-2026-12-01_to_2026-12-31.xlsx');
  });
});

describe('performance and feedback model helpers', () => {
  it('exposes plain Vietnamese fallback messages', () => {
    expect(PERFORMANCE_ERROR_FALLBACK).toBe(
      'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.'
    );
    expect(FEEDBACK_TRENDS_ERROR_FALLBACK).toBe(
      'Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.'
    );
  });

  it('zero-fills missing hourly serve trend slots 0..23 and drops out-of-range slots', () => {
    const result = zeroFillHourlyServeTrend([
      { hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 },
      { hourSlot: 24, completedCount: 5, avgServeMinutes: 9, avgWaitMinutes: 1 },
      { hourSlot: -1, completedCount: 2, avgServeMinutes: 4, avgWaitMinutes: 1 },
    ]);

    expect(result).toHaveLength(24);
    expect(result.map((point) => point.hourSlot)).toEqual(
      Array.from({ length: 24 }, (item, hour) => {
        void item;
        return hour;
      })
    );
    expect(result[9]).toEqual({
      hourSlot: 9,
      completedCount: 12,
      avgServeMinutes: 17,
      avgWaitMinutes: 6.5,
    });
    expect(result[0]).toEqual({
      hourSlot: 0,
      completedCount: 0,
      avgServeMinutes: 0,
      avgWaitMinutes: 0,
    });
    expect(result[23].completedCount).toBe(0);
  });

  it('sorts staff leaderboard by servedCount desc, positive rate desc with null last, then staffCode asc', () => {
    const rows = [
      {
        staffId: 's-zero',
        staffCode: 'STAFF-0001',
        staffName: 'Chưa phục vụ A',
        servedCount: 0,
        avgServeMinutes: 0,
        overtimeCount: 0,
        totalFeedbackCount: 2,
        positiveFeedbackCount: 2,
        positiveFeedbackRate: 100,
      },
      {
        staffId: 's-2',
        staffCode: 'STAFF-0002',
        staffName: 'Lan',
        servedCount: 10,
        avgServeMinutes: 12,
        overtimeCount: 1,
        totalFeedbackCount: 5,
        positiveFeedbackCount: 3,
        positiveFeedbackRate: 60,
      },
      {
        staffId: 's-null',
        staffCode: 'STAFF-0005',
        staffName: 'Không đánh giá',
        servedCount: 10,
        avgServeMinutes: 14,
        overtimeCount: 2,
        totalFeedbackCount: 0,
        positiveFeedbackCount: 0,
        positiveFeedbackRate: null,
      },
      {
        staffId: 's-3',
        staffCode: 'STAFF-0003',
        staffName: 'Minh',
        servedCount: 10,
        avgServeMinutes: 11,
        overtimeCount: 0,
        totalFeedbackCount: 8,
        positiveFeedbackCount: 7,
        positiveFeedbackRate: 87.5,
      },
      {
        staffId: 's-1',
        staffCode: 'STAFF-0001',
        staffName: 'An',
        servedCount: 10,
        avgServeMinutes: 10,
        overtimeCount: 0,
        totalFeedbackCount: 5,
        positiveFeedbackCount: 3,
        positiveFeedbackRate: 60,
      },
      {
        staffId: 's-4',
        staffCode: 'STAFF-0004',
        staffName: 'Bình',
        servedCount: 15,
        avgServeMinutes: 13,
        overtimeCount: 3,
        totalFeedbackCount: 9,
        positiveFeedbackCount: 5,
        positiveFeedbackRate: 55.6,
      },
      {
        staffId: 's-zero-2',
        staffCode: 'STAFF-0000',
        staffName: 'Chưa phục vụ B',
        servedCount: 0,
        avgServeMinutes: 0,
        overtimeCount: 0,
        totalFeedbackCount: 0,
        positiveFeedbackCount: 0,
        positiveFeedbackRate: null,
      },
    ];
    const originalOrder = rows.map((row) => row.staffId);

    const sorted = sortStaffLeaderboard(rows);

    expect(sorted.map((row) => row.staffId)).toEqual([
      's-4',
      's-3',
      's-1',
      's-2',
      's-null',
      's-zero',
      's-zero-2',
    ]);
    expect(rows.map((row) => row.staffId)).toEqual(originalOrder);
  });

  it('normalizes ratingDistribution string keys 1..5 to safe integers and defaults missing keys to 0', () => {
    expect(
      normalizeRatingDistribution({
        '1': 1,
        '2': 0,
        '3': 2.9,
        '4': -3,
        '5': Number.NaN,
        '9': 99,
      })
    ).toEqual({ 1: 1, 2: 0, 3: 2, 4: 0, 5: 0 });

    expect(normalizeRatingDistribution({ '5': 7 })).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 7 });
    expect(normalizeRatingDistribution(null)).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    expect(normalizeRatingDistribution(undefined)).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  });
});

describe('export error mapping', () => {
  it('maps DASH_001 to an inline date-range message', () => {
    expect(mapExportError(400, 'DASH_001')).toEqual({
      kind: 'date-range',
      message: ANALYTICS_INVALID_DATE_RANGE_MESSAGE,
    });
  });

  it('maps DASH_003 to the XLSX fallback alert', () => {
    expect(mapExportError(500, 'DASH_003')).toEqual({
      kind: 'xlsx',
      message: 'Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.',
    });
  });

  it('maps network and 5XX errors to a manual retry error without raw codes', () => {
    expect(mapExportError(0, undefined)).toEqual({
      kind: 'retry',
      message: EXPORT_RETRY_MESSAGE,
    });
    const serverError = mapExportError(502, 'SYS_001');
    expect(serverError.kind).toBe('retry');
    expect(serverError.message).not.toContain('SYS_001');

    const unknownClientError = mapExportError(400, 'SYS_006');
    expect(unknownClientError.kind).toBe('retry');
    expect(unknownClientError.message).not.toContain('SYS_006');
  });

  it('reads an errorCode safely from unknown JSON error payloads', () => {
    expect(readExportErrorCode({ errorCode: 'DASH_003' })).toBe('DASH_003');
    expect(readExportErrorCode({ errorCode: 123 })).toBeUndefined();
    expect(readExportErrorCode(null)).toBeUndefined();
    expect(readExportErrorCode('DASH_003')).toBeUndefined();
  });
});
