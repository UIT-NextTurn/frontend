import { buildTenantStatusDonutSlices, fillPlatformTrafficSeries } from './overview-telemetry';

describe('overview-telemetry', () => {
  it('zero-fills missing calendar days across 7, 30, and 90 day windows ending at generatedAt', () => {
    const filled7 = fillPlatformTrafficSeries(
      [
        {
          reportDate: '2026-12-17',
          ticketsIssued: 120,
          ticketsCompleted: 100,
          ticketsNoShow: 5,
        },
      ],
      '2026-12-17T08:00:00',
      7
    );

    expect(filled7).toHaveLength(7);
    expect(filled7[0]?.reportDate).toBe('2026-12-11');
    expect(filled7[0]?.ticketsIssued).toBe(0);
    expect(filled7[6]).toEqual({
      reportDate: '2026-12-17',
      ticketsIssued: 120,
      ticketsCompleted: 100,
      ticketsNoShow: 5,
    });

    expect(fillPlatformTrafficSeries([], '2026-12-17T08:00:00', 30)).toHaveLength(30);
    expect(fillPlatformTrafficSeries([], '2026-12-17T08:00:00', 90)).toHaveLength(90);
  });

  it('derives REJECTED slice and omits it completely when zero', () => {
    const withRejected = buildTenantStatusDonutSlices({
      totalTenants: 10,
      activeTenants: 5,
      pendingApprovalTenants: 2,
      suspendedTenants: 1,
    });
    expect(withRejected.find((s) => s.status === 'REJECTED')?.count).toBe(2);

    const withoutRejected = buildTenantStatusDonutSlices({
      totalTenants: 8,
      activeTenants: 5,
      pendingApprovalTenants: 2,
      suspendedTenants: 1,
    });
    expect(withoutRejected.find((s) => s.status === 'REJECTED')).toBeUndefined();
  });
});
