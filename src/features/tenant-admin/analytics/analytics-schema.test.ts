import {
  ANALYTICS_EXPORT_FORMATS,
  ANALYTICS_TABS,
  cancellationNoShowAnalyticsSchema,
  csatTrendPointSchema,
  feedbackTrendAnalyticsSchema,
  hourlyTrafficPointSchema,
  serviceOutcomeBreakdownSchema,
} from './analytics.schema';

const baseAnalytics = {
  totalTickets: 42,
  completedTickets: 30,
  noShowTickets: 3,
  noShowRate: 7.1,
  totalAppointments: 20,
  cancelledAppointments: 1,
  cancellationRate: 5,
  appointmentTickets: 17,
  walkInTickets: 25,
  appointmentShareRate: 40.5,
  walkInShareRate: 59.5,
};

describe('cancellationNoShowAnalyticsSchema', () => {
  it('parses a complete upstream payload with hourly and service breakdown rows', () => {
    const parsed = cancellationNoShowAnalyticsSchema.parse({
      ...baseAnalytics,
      fromDate: '2026-12-20',
      toDate: '2026-12-20',
      serviceId: null,
      staffId: null,
      hourlyBreakdown: [
        {
          hourSlot: 9,
          totalTickets: 12,
          completedTickets: 9,
          noShowTickets: 1,
          avgWaitMinutes: 6.5,
        },
      ],
      serviceBreakdown: [
        {
          serviceId: 'svc-1',
          serviceCode: 'SVC-001',
          serviceName: 'Khám tổng quát',
          totalTickets: 42,
          completedTickets: 30,
          noShowTickets: 3,
          noShowRate: 7.1,
          totalAppointments: 20,
          cancelledAppointments: 1,
          cancellationRate: 5,
        },
      ],
    });

    expect(parsed.hourlyBreakdown).toHaveLength(1);
    expect(parsed.serviceBreakdown).toHaveLength(1);
    expect(parsed.appointmentShareRate).toBe(40.5);
  });

  it('defaults null and absent nullable breakdown arrays to empty arrays', () => {
    expect(
      cancellationNoShowAnalyticsSchema.parse({
        ...baseAnalytics,
        hourlyBreakdown: null,
        serviceBreakdown: null,
      })
    ).toMatchObject({ hourlyBreakdown: [], serviceBreakdown: [] });

    expect(cancellationNoShowAnalyticsSchema.parse(baseAnalytics)).toMatchObject({
      hourlyBreakdown: [],
      serviceBreakdown: [],
    });
  });

  it('rejects malformed numeric analytics payloads', () => {
    const result = cancellationNoShowAnalyticsSchema.safeParse({
      ...baseAnalytics,
      totalTickets: 'wrong',
    });
    expect(result.success).toBe(false);
  });

  it('exposes the canonical tab/export enums and nested point schemas', () => {
    expect(ANALYTICS_TABS).toEqual(['cancellations', 'performance', 'feedback']);
    expect(ANALYTICS_EXPORT_FORMATS).toEqual(['CSV', 'XLSX']);
    expect(
      hourlyTrafficPointSchema.parse({
        hourSlot: 9,
        totalTickets: 12,
        completedTickets: 9,
        noShowTickets: 1,
        avgWaitMinutes: 6.5,
      }).hourSlot
    ).toBe(9);
    expect(
      serviceOutcomeBreakdownSchema.parse({
        serviceId: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        totalTickets: 42,
        completedTickets: 30,
        noShowTickets: 3,
        noShowRate: 7.1,
        totalAppointments: 20,
        cancelledAppointments: 1,
        cancellationRate: 5,
      }).serviceCode
    ).toBe('SVC-001');
  });
});

describe('feedbackTrendAnalyticsSchema', () => {
  const baseTrend = {
    periodLabel: '2026-W49',
    periodStart: '2026-11-30',
    totalFeedbacks: 4,
    averageRating: 4.5,
    csatPercentage: 75,
  };

  const baseFeedback = {
    fromDate: '2026-12-20',
    toDate: '2026-12-20',
    serviceId: null,
    providerId: null,
    totalFeedbacks: 9,
    averageRating: 4.4,
    csatPercentage: 77.8,
    negativeCount: 1,
  };

  it('parses CSAT trend points and full feedback trend payloads', () => {
    expect(csatTrendPointSchema.parse(baseTrend).periodLabel).toBe('2026-W49');
    const parsed = feedbackTrendAnalyticsSchema.parse({
      ...baseFeedback,
      ratingDistribution: { '1': 1, '5': 5 },
      weeklyTrends: [baseTrend],
      monthlyTrends: [{ ...baseTrend, periodLabel: '2026-12', periodStart: '2026-12-01' }],
    });

    expect(parsed.ratingDistribution).toEqual({ '1': 1, '5': 5 });
    expect(parsed.weeklyTrends).toHaveLength(1);
    expect(parsed.monthlyTrends).toHaveLength(1);
  });

  it('defaults missing or null rating distribution and trend arrays', () => {
    expect(
      feedbackTrendAnalyticsSchema.parse({
        ...baseFeedback,
        ratingDistribution: null,
        weeklyTrends: null,
        monthlyTrends: null,
      })
    ).toMatchObject({ ratingDistribution: {}, weeklyTrends: [], monthlyTrends: [] });

    expect(feedbackTrendAnalyticsSchema.parse(baseFeedback)).toMatchObject({
      ratingDistribution: {},
      weeklyTrends: [],
      monthlyTrends: [],
    });
  });

  it('rejects malformed feedback trend payloads', () => {
    expect(
      feedbackTrendAnalyticsSchema.safeParse({ ...baseFeedback, totalFeedbacks: 'wrong' }).success
    ).toBe(false);
    expect(
      feedbackTrendAnalyticsSchema.safeParse({
        ...baseFeedback,
        ratingDistribution: { '1': 'wrong' },
      }).success
    ).toBe(false);
  });
});
