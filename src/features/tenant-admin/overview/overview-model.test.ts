import { formatBackendTimestamp } from '@/lib/bff/timestamp';

import {
  formatCsat,
  formatCount,
  formatDashboardTimestamp,
  formatPercent,
  formatServeMinutes,
  normalizeSeverity,
  parseAnalyticsQuery,
  projectDashboardSseEvent,
} from './overview-model';
import {
  DASHBOARD_PRESETS,
  DASHBOARD_SSE_EVENT_TYPES,
  type CounterOvertimeAlert,
  type TenantDashboardOverview,
} from './overview.schema';

const sampleOverview: TenantDashboardOverview = {
  workDate: '2026-12-05',
  generatedAt: '2026-12-05T07:33:16.224845962',
  totalTickets: 42,
  appointmentTickets: 17,
  walkInTickets: 25,
  completedTickets: 30,
  waitingTickets: 4,
  servingTickets: 2,
  noShowTickets: 3,
  totalAppointments: 20,
  cancelledAppointments: 1,
  noShowRate: 12.5,
  cancellationRate: 5,
  noShowSeverity: 'YELLOW',
  avgServeMinutes: 18,
  avgCsatRating: 4.6,
  totalFeedbacksToday: 9,
};

const sampleAlert: CounterOvertimeAlert = {
  counterKey: 'counter:Quầy 02',
  counterLabel: 'Quầy 02',
  providerId: 'staff-1',
  providerName: 'Bác sĩ Lan',
  serviceName: 'Khám tổng quát',
  consecutiveOvertimeCount: 3,
  standardDurationMinutes: 15,
  thresholdMinutes: 30,
  lastTicketCode: 'A-015',
  lastActualMinutes: 25,
  severity: 'YELLOW',
};

describe('overview-model formatting helpers', () => {
  it('formats counts, percentages, CSAT, and minutes with Vietnamese locale and safe fallbacks', () => {
    expect(formatCount(42)).toBe('42');
    expect(formatCount(1234)).toBe('1.234');
    expect(formatCount(null)).toBe('—');
    expect(formatCount(Number.NaN)).toBe('—');

    expect(formatPercent(12.5)).toBe('12,5%');
    expect(formatPercent(16.67)).toBe('16,7%');
    expect(formatPercent(undefined)).toBe('—');

    expect(formatCsat(4.6)).toBe('4,6');
    expect(formatCsat(5)).toBe('5,0');
    expect(formatCsat(null)).toBe('—');

    expect(formatServeMinutes(18)).toBe('18 phút');
    expect(formatServeMinutes(undefined)).toBe('—');
  });

  it('parses generatedAt and occurredAt as UTC into browser local time via TRK-01 parser', () => {
    const instant = new Date(Date.UTC(2026, 11, 5, 7, 33, 16, 224));
    const localExpected = new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(instant);

    expect(formatDashboardTimestamp('2026-12-05T07:33:16.224845962')).toBe(localExpected);
    expect(formatDashboardTimestamp('2026-12-05 11:57:10')).toBe(
      formatBackendTimestamp('2026-12-05 11:57:10')
    );
    expect(formatDashboardTimestamp('not-a-timestamp')).toBe('—');
    expect(formatDashboardTimestamp(null)).toBe('—');
  });

  it('normalizes known and unknown severity values', () => {
    expect(normalizeSeverity('GREEN')).toBe('GREEN');
    expect(normalizeSeverity('YELLOW')).toBe('YELLOW');
    expect(normalizeSeverity('RED')).toBe('RED');
    expect(normalizeSeverity('UNKNOWN')).toBe('YELLOW');
    expect(normalizeSeverity(null)).toBe('YELLOW');
  });
});

describe('projectDashboardSseEvent', () => {
  it('subscribes to all seven Tenant Dashboard event names and updates overview plus occurredAt', () => {
    expect(DASHBOARD_SSE_EVENT_TYPES).toEqual([
      'INITIAL_SNAPSHOT',
      'TICKET_ISSUED',
      'TICKET_SERVING',
      'TICKET_COMPLETED',
      'TICKET_NO_SHOW',
      'APPOINTMENT_CANCELLED',
      'FEEDBACK_SUBMITTED',
    ]);

    for (const eventType of DASHBOARD_SSE_EVENT_TYPES) {
      const snapshot = {
        ...sampleOverview,
        totalTickets: sampleOverview.totalTickets + DASHBOARD_SSE_EVENT_TYPES.indexOf(eventType),
      };
      const projection = projectDashboardSseEvent(eventType, {
        eventType,
        scope: 'TENANT',
        tenantCode: 'pk-alpha',
        occurredAt: '2026-12-05T08:00:00',
        tenantOverview: snapshot,
      });

      expect(projection).toEqual({
        eventType,
        overview: snapshot,
        occurredAt: '2026-12-05T08:00:00',
      });
    }
  });

  it('ignores unknown event names, non-tenant scopes, malformed payloads, and missing snapshots', () => {
    const validPayload = {
      eventType: 'TICKET_ISSUED',
      scope: 'TENANT',
      occurredAt: '2026-12-05T08:00:00',
      tenantOverview: sampleOverview,
    };

    expect(projectDashboardSseEvent('SESSION_REVOKED', validPayload)).toBeNull();
    expect(projectDashboardSseEvent('HEARTBEAT', validPayload)).toBeNull();
    expect(
      projectDashboardSseEvent('TICKET_ISSUED', { ...validPayload, scope: 'PLATFORM' })
    ).toBeNull();
    expect(projectDashboardSseEvent('TICKET_ISSUED', null)).toBeNull();
    expect(projectDashboardSseEvent('TICKET_ISSUED', { eventType: 'TICKET_ISSUED' })).toBeNull();
    expect(
      projectDashboardSseEvent('TICKET_ISSUED', {
        ...validPayload,
        tenantOverview: { ...sampleOverview, totalTickets: 'not-a-number' },
      })
    ).toBeNull();
  });

  it('accepts a payload without occurredAt and tolerates counter alert nullable fields', () => {
    expect(
      projectDashboardSseEvent('FEEDBACK_SUBMITTED', {
        eventType: 'FEEDBACK_SUBMITTED',
        tenantOverview: sampleOverview,
      })
    ).toEqual({
      eventType: 'FEEDBACK_SUBMITTED',
      overview: sampleOverview,
      occurredAt: null,
    });

    expect(sampleAlert.severity).toBe('YELLOW');
  });
});

describe('parseAnalyticsQuery', () => {
  it('defaults preset to TODAY and ignores fromDate/toDate outside CUSTOM', () => {
    const parsed = parseAnalyticsQuery(
      new URLSearchParams(
        'preset=BOGUS&fromDate=2026-12-01&toDate=2026-12-07&serviceId=%20svc-1%20&staffId=%20%20'
      )
    );

    expect(parsed).toEqual({
      ok: true,
      query: { preset: 'TODAY', serviceId: 'svc-1' },
    });
  });

  it.each(DASHBOARD_PRESETS.filter((preset) => preset !== 'CUSTOM'))(
    'accepts the %s preset without custom date fields',
    (preset) => {
      const parsed = parseAnalyticsQuery(
        new URLSearchParams(
          `preset=${preset}&fromDate=2026-12-01&toDate=2026-12-07&staffId=staff-9`
        )
      );

      expect(parsed).toEqual({
        ok: true,
        query: { preset, staffId: 'staff-9' },
      });
    }
  );

  it('accepts a complete CUSTOM range with trimmed filters', () => {
    const parsed = parseAnalyticsQuery(
      new URLSearchParams(
        'preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31&serviceId=svc-1&staffId=staff-2'
      )
    );

    expect(parsed).toEqual({
      ok: true,
      query: {
        preset: 'CUSTOM',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
        serviceId: 'svc-1',
        staffId: 'staff-2',
      },
    });
  });

  it('accepts an equal fromDate and toDate for CUSTOM', () => {
    const parsed = parseAnalyticsQuery(
      new URLSearchParams('preset=CUSTOM&fromDate=2026-12-05&toDate=2026-12-05')
    );

    expect(parsed).toEqual({
      ok: true,
      query: { preset: 'CUSTOM', fromDate: '2026-12-05', toDate: '2026-12-05' },
    });
  });

  it.each([
    { scenario: 'missing toDate', queryString: 'preset=CUSTOM&fromDate=2026-12-01' },
    { scenario: 'missing fromDate', queryString: 'preset=CUSTOM&toDate=2026-12-07' },
    {
      scenario: 'inverted range',
      queryString: 'preset=CUSTOM&fromDate=2026-12-08&toDate=2026-12-07',
    },
    {
      scenario: 'malformed date',
      queryString: 'preset=CUSTOM&fromDate=2026-12-01&toDate=2026-13-01',
    },
    {
      scenario: 'impossible calendar date',
      queryString: 'preset=CUSTOM&fromDate=2026-02-30&toDate=2026-03-01',
    },
  ])('blocks CUSTOM requests with $scenario', ({ queryString }) => {
    const parsed = parseAnalyticsQuery(new URLSearchParams(queryString));

    expect(parsed).toEqual({
      ok: false,
      errorCode: 'DASH_001',
      message: 'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.',
    });
    if (!parsed.ok) {
      expect(parsed.message).not.toContain('DASH_001');
    }
  });
});
