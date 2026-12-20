import {
  ANALYTICS_EXPORT_FORMATS,
  ANALYTICS_TABS,
  cancellationNoShowAnalyticsSchema,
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
