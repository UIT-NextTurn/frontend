import {
  FEEDBACK_DATE_RANGE_ERROR_MESSAGE,
  buildFeedbackFilterQueryString,
  buildFeedbackListQueryString,
  buildFeedbackUrlPatch,
  formatFeedbackComment,
  formatFeedbackTimestamp,
  getCriteriaTags,
  getFeedbackDateRangeError,
  parseFeedbackFilterState,
  parseFeedbackQuery,
  type FeedbackFilterState,
  type RawFeedbackUrlState,
} from './feedback-model';

const EMPTY_RAW: RawFeedbackUrlState = {
  ratingScore: null,
  negativeOnly: null,
  serviceId: null,
  providerId: null,
  fromDate: null,
  toDate: null,
  page: null,
  size: null,
};

describe('feedback URL state sanitization', () => {
  it('defaults empty URL state to cleared filters, page 1, and size 20', () => {
    expect(parseFeedbackFilterState(EMPTY_RAW)).toEqual({
      ratingScore: null,
      negativeOnly: false,
      serviceId: null,
      providerId: null,
      fromDate: null,
      toDate: null,
      page: 1,
      size: 20,
    });
  });

  it('accepts canonical URL values and trims text filters', () => {
    expect(
      parseFeedbackFilterState({
        ratingScore: ' 5 ',
        negativeOnly: 'true',
        serviceId: '  svc-1  ',
        providerId: ' staff-1 ',
        fromDate: ' 2026-12-01 ',
        toDate: ' 2026-12-31 ',
        page: '3',
        size: '50',
      })
    ).toEqual({
      ratingScore: 5,
      negativeOnly: true,
      serviceId: 'svc-1',
      providerId: 'staff-1',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      page: 3,
      size: 50,
    });
  });

  it('rejects rating scores outside 1..5 and accepts only negativeOnly=true', () => {
    for (const invalid of ['0', '6', '2.5', 'abc', '']) {
      expect(
        parseFeedbackFilterState({ ...EMPTY_RAW, ratingScore: invalid }).ratingScore
      ).toBeNull();
    }
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, negativeOnly: 'false' }).negativeOnly).toBe(
      false
    );
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, negativeOnly: 'TRUE' }).negativeOnly).toBe(
      false
    );
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, negativeOnly: 'true' }).negativeOnly).toBe(
      true
    );
  });

  it('normalizes page and size to the 1-based page and 20/50/100 allowlist', () => {
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, page: '0', size: '25' })).toMatchObject({
      page: 1,
      size: 20,
    });
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, page: '2.9', size: '500' })).toMatchObject({
      page: 2,
      size: 100,
    });
    expect(parseFeedbackFilterState({ ...EMPTY_RAW, page: 'abc', size: '100' })).toMatchObject({
      page: 1,
      size: 100,
    });
  });

  it('clears malformed dates and blank ids silently', () => {
    expect(
      parseFeedbackFilterState({
        ...EMPTY_RAW,
        serviceId: '   ',
        providerId: '',
        fromDate: '2026-02-30',
        toDate: 'not-a-date',
      })
    ).toMatchObject({
      serviceId: null,
      providerId: null,
      fromDate: null,
      toDate: null,
    });
  });

  it('builds a canonical URL patch that clears defaults and invalid values', () => {
    const raw: RawFeedbackUrlState = {
      ratingScore: ' 3 ',
      negativeOnly: 'TRUE',
      serviceId: ' svc-1 ',
      providerId: ' ',
      fromDate: '2026-12-01',
      toDate: 'bad',
      page: '1',
      size: '20',
    };
    const state = parseFeedbackFilterState(raw);
    expect(buildFeedbackUrlPatch(raw, state)).toEqual({
      ratingScore: '3',
      negativeOnly: null,
      serviceId: 'svc-1',
      providerId: null,
      toDate: null,
      page: null,
      size: null,
    });
  });

  it('returns an empty patch when URL state is already canonical', () => {
    const raw: RawFeedbackUrlState = {
      ratingScore: '3',
      negativeOnly: 'true',
      serviceId: 'svc-1',
      providerId: 'staff-1',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
      page: '2',
      size: '50',
    };
    const state = parseFeedbackFilterState(raw);
    expect(buildFeedbackUrlPatch(raw, state)).toEqual({});
  });
});

describe('feedback date range validation', () => {
  const base: FeedbackFilterState = {
    ratingScore: null,
    negativeOnly: false,
    serviceId: null,
    providerId: null,
    fromDate: null,
    toDate: null,
    page: 1,
    size: 20,
  };

  it('allows omitted dates and complete ordered ranges', () => {
    expect(getFeedbackDateRangeError(base)).toBeNull();
    expect(
      getFeedbackDateRangeError({ ...base, fromDate: '2026-12-01', toDate: '2026-12-01' })
    ).toBeNull();
    expect(
      getFeedbackDateRangeError({ ...base, fromDate: '2026-12-01', toDate: '2026-12-31' })
    ).toBeNull();
  });

  it('rejects one-sided and inverted ranges with the inline Vietnamese error', () => {
    expect(getFeedbackDateRangeError({ ...base, fromDate: '2026-12-01' })).toBe(
      FEEDBACK_DATE_RANGE_ERROR_MESSAGE
    );
    expect(getFeedbackDateRangeError({ ...base, toDate: '2026-12-31' })).toBe(
      FEEDBACK_DATE_RANGE_ERROR_MESSAGE
    );
    expect(
      getFeedbackDateRangeError({ ...base, fromDate: '2026-12-31', toDate: '2026-12-01' })
    ).toBe(FEEDBACK_DATE_RANGE_ERROR_MESSAGE);
  });
});

describe('feedback query string builders', () => {
  const filters: FeedbackFilterState = {
    ratingScore: 4,
    negativeOnly: true,
    serviceId: 'svc-1',
    providerId: 'staff-1',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    page: 2,
    size: 50,
  };

  it('serializes active filters for both summary and list endpoints', () => {
    expect(buildFeedbackFilterQueryString(filters)).toBe(
      'ratingScore=4&negativeOnly=true&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31'
    );
    expect(buildFeedbackFilterQueryString(parseFeedbackFilterState(EMPTY_RAW))).toBe('');
  });

  it('adds the 1-based page and size to list queries only', () => {
    expect(buildFeedbackListQueryString(filters)).toBe(
      'ratingScore=4&negativeOnly=true&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31&page=2&size=50'
    );
    expect(buildFeedbackListQueryString(parseFeedbackFilterState(EMPTY_RAW))).toBe(
      'page=1&size=20'
    );
  });
});

describe('BFF feedback query parsing', () => {
  it('forwards valid filters and ignores paging and sort parameters', () => {
    const params = new URLSearchParams(
      'ratingScore=5&negativeOnly=true&serviceId= svc-1 &providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31&page=4&size=100&sort=ratingScore,desc&dir=asc'
    );
    expect(parseFeedbackQuery(params)).toEqual({
      ok: true,
      query: {
        ratingScore: '5',
        negativeOnly: 'true',
        serviceId: 'svc-1',
        providerId: 'staff-1',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      },
    });
  });

  it('silently drops invalid ratingScore, non-true negativeOnly, and blank ids', () => {
    const params = new URLSearchParams(
      'ratingScore=9&negativeOnly=TRUE&serviceId=%20%20&providerId='
    );
    expect(parseFeedbackQuery(params)).toEqual({ ok: true, query: {} });
  });

  it('returns an empty query when no filters are present', () => {
    expect(parseFeedbackQuery(new URLSearchParams())).toEqual({ ok: true, query: {} });
  });

  it('rejects one-sided, malformed, and inverted date ranges', () => {
    const cases = [
      'fromDate=2026-12-01',
      'toDate=2026-12-31',
      'fromDate=2026-12-01&toDate=2026-02-30',
      'fromDate=bad&toDate=2026-12-31',
      'fromDate=2026-12-31&toDate=2026-12-01',
    ];
    for (const search of cases) {
      expect(parseFeedbackQuery(new URLSearchParams(search))).toEqual({
        ok: false,
        errorCode: 'SYS_006',
        message: FEEDBACK_DATE_RANGE_ERROR_MESSAGE,
      });
    }
  });
});

describe('feedback display helpers', () => {
  it('formats backend timestamps as UTC wall-clock in the requested timezone', () => {
    expect(
      formatFeedbackTimestamp('2026-12-05T07:33:16.224845962', {
        locale: 'en-GB',
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    ).toBe('14:33:16');
    expect(formatFeedbackTimestamp(null)).toBe('—');
    expect(formatFeedbackTimestamp('')).toBe('—');
    expect(formatFeedbackTimestamp('not-a-timestamp')).toBe('—');
  });

  it('trims comments while preserving < and > verbatim for plain-text rendering', () => {
    expect(formatFeedbackComment(null)).toBe('');
    expect(formatFeedbackComment(undefined)).toBe('');
    expect(formatFeedbackComment('   ')).toBe('');
    expect(formatFeedbackComment('  Rất tốt  ')).toBe('Rất tốt');
    expect(formatFeedbackComment('<b>Rất tốt</b><script>alert(1)</script>')).toBe(
      '<b>Rất tốt</b><script>alert(1)</script>'
    );
    expect(formatFeedbackComment('  Thời gian chờ < 5 phút, phí > 100k  ')).toBe(
      'Thời gian chờ < 5 phút, phí > 100k'
    );
  });

  it('extracts non-empty criteria tags from criteriaRatings', () => {
    expect(getCriteriaTags(null)).toEqual([]);
    expect(getCriteriaTags(undefined)).toEqual([]);
    expect(
      getCriteriaTags({
        'Thái độ phục vụ': 5,
        'Thời gian chờ': 4,
        '   ': 3,
        'Không có giá trị': null,
      })
    ).toEqual(['Thái độ phục vụ', 'Thời gian chờ']);
    expect(getCriteriaTags({ '  Thái độ phục vụ  ': { note: 'x' } })).toEqual(['Thái độ phục vụ']);
  });
});
