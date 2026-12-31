import { render, screen } from '@testing-library/react';

import TenantSchedulePage from './page';

const mockCookieGet = jest.fn();
const mockResolveTenantTimeZone = jest.fn<Promise<string>, [string]>();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('@/lib/bff/tenant-timezone', () => ({
  resolveTenantTimeZone: (tenantCode: string) => mockResolveTenantTimeZone(tenantCode),
}));

jest.mock('@/features/tenant-admin/schedule/shift-schedule-screen', () => ({
  ShiftScheduleScreen: ({
    tenantSlug,
    initialTodayIso,
  }: {
    tenantSlug: string;
    initialTodayIso?: string;
  }) => (
    <div
      data-testid="shift-schedule-screen"
      data-tenant-slug={tenantSlug}
      data-initial-today-iso={initialTodayIso ?? ''}
    >
      Schedule for {tenantSlug} ({initialTodayIso})
    </div>
  ),
}));

describe('/[tenantSlug]/tenant/schedule page', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T18:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCookieGet.mockReset();
    mockResolveTenantTimeZone.mockReset();
  });

  it.each([
    { timeZone: 'UTC', expectedTodayIso: '2026-12-20' },
    { timeZone: 'America/Los_Angeles', expectedTodayIso: '2026-12-20' },
    { timeZone: 'Asia/Ho_Chi_Minh', expectedTodayIso: '2026-12-21' },
  ])(
    'computes initialTodayIso=$expectedTodayIso at 2026-12-20T18:00:00Z for $timeZone Tenant',
    async ({ timeZone, expectedTodayIso }) => {
      mockCookieGet.mockImplementation((name: string) => {
        if (name === 'nt_access_token') {
          return { name, value: 'valid-access-jwt' };
        }
        if (name === 'nt_session_meta') {
          return {
            name,
            value: JSON.stringify({
              userId: 'ta-1',
              email: 'admin@pk-alpha.vn',
              fullName: 'Nguyễn Văn An',
              primaryRole: 'TENANT_ADMIN',
              roles: ['TENANT_ADMIN'],
              tenantCode: 'pk-alpha',
            }),
          };
        }
        return undefined;
      });
      mockResolveTenantTimeZone.mockResolvedValueOnce(timeZone);

      const ui = await TenantSchedulePage({
        params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      });
      render(ui);

      expect(mockResolveTenantTimeZone).toHaveBeenCalledWith('pk-alpha');
      const screenNode = screen.getByTestId('shift-schedule-screen');
      expect(screenNode).toHaveAttribute('data-tenant-slug', 'pk-alpha');
      expect(screenNode).toHaveAttribute('data-initial-today-iso', expectedTodayIso);
    }
  );
});
