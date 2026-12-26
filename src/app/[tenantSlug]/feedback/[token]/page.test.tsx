import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import FeedbackPage, { metadata } from './page';

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);

describe('/[tenantSlug]/feedback/[token]', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    jest.restoreAllMocks();
  });

  it('opts the token route out of the Referer header', () => {
    expect(metadata.referrer).toBe('no-referrer');
    expect(metadata.title).toBe('Đánh giá trải nghiệm — NextTurn');
  });

  it('renders Customer Feedback inside CustomerWebShell for the route parameters', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { ticketCode: 'A-042', serviceName: 'Khám tổng quát' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const ui = await FeedbackPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha', token: 'tok-1' }),
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

    expect(await screen.findByText('A-042')).toBeInTheDocument();
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/public/pk-alpha/feedback/tok-1');
    expect(screen.getByRole('link', { name: 'Phòng khám Alpha' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('navigation', { name: 'Điều hướng khách hàng' })).toBeInTheDocument();
  });
});
