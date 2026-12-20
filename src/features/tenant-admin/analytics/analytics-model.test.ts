import { ANALYTICS_INVALID_DATE_RANGE_MESSAGE } from '@/features/tenant-admin/overview/overview.schema';

import {
  EXPORT_RETRY_MESSAGE,
  buildAnalyticsQueryString,
  buildAnalyticsUrlPatch,
  extractContentDispositionFilename,
  getCustomDateRangeError,
  mapExportError,
  parseAnalyticsExportFormat,
  parseAnalyticsFilterState,
  readExportErrorCode,
  resolveAnalyticsDateRange,
  resolveReportFilename,
  sanitizeReportFilename,
  zeroFillHourlyBreakdown,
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
