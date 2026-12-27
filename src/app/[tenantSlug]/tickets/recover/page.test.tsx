import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TicketRecoverPage from './page';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  useRouter: () => ({
    refresh: jest.fn(),
  }),
}));

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/tickets/ticket-recovery-screen', () => ({
  TicketRecoveryScreen: ({
    tenantSlug,
    tenantName,
    initialPhone,
    initialServiceId,
  }: {
    tenantSlug: string;
    tenantName: string;
    initialPhone?: string;
    initialServiceId?: string;
  }) => (
    <div data-testid="ticket-recovery-screen">
      {tenantSlug}|{tenantName}|{initialPhone ?? 'none'}|{initialServiceId ?? 'none'}
    </div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);
const mockNotFound = jest.mocked(notFound);

describe('/[tenantSlug]/tickets/recover page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    mockNotFound.mockClear();
  });

  it('forwards trimmed customerPhone and serviceId query params to TicketRecoveryScreen', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await TicketRecoverPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({
        customerPhone: '  0907778888  ',
        serviceId: '  svc-1  ',
      }),
    });
    render(ui);

    expect(screen.getByTestId('ticket-recovery-screen')).toHaveTextContent(
      'pk-alpha|Phòng khám Alpha|0907778888|svc-1'
    );
  });

  it('passes undefined when searchParams are missing or blank', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const uiWithoutSearchParams = await TicketRecoverPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    const { unmount } = render(uiWithoutSearchParams);

    expect(screen.getByTestId('ticket-recovery-screen')).toHaveTextContent(
      'pk-alpha|Phòng khám Alpha|none|none'
    );
    unmount();

    const uiWithBlankSearchParams = await TicketRecoverPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({
        customerPhone: '   ',
        serviceId: '',
      }),
    });
    render(uiWithBlankSearchParams);

    expect(screen.getByTestId('ticket-recovery-screen')).toHaveTextContent(
      'pk-alpha|Phòng khám Alpha|none|none'
    );
  });

  it('normalizes array query parameters by taking the first trimmed value', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await TicketRecoverPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({
        customerPhone: [' 0901234567 ', '0911111111'],
        serviceId: [' svc-2 ', 'svc-3'],
      }),
    });
    render(ui);

    expect(screen.getByTestId('ticket-recovery-screen')).toHaveTextContent(
      'pk-alpha|Phòng khám Alpha|0901234567|svc-2'
    );
  });

  it('invokes notFound() when tenant lookup returns HTTP 404', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    await expect(
      TicketRecoverPage({
        params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders unavailable view when tenant lookup fails with a non-404 error', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến nền tảng tra cứu.',
    });

    const ui = await TicketRecoverPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({}),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể kết nối đến nền tảng tra cứu.');
  });
});
