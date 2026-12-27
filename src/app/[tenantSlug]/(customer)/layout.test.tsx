import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import CustomerRouteLayout from './layout';

const mockUsePathname = jest.fn<string | null, []>();

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  usePathname: () => mockUsePathname(),
  useRouter: () => ({
    refresh: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);
const mockNotFound = jest.mocked(notFound);

describe('/[tenantSlug]/(customer)/layout', () => {
  beforeEach(() => {
    mockUsePathname.mockReset();
    mockUsePathname.mockReturnValue('/pk-alpha');
  });

  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    mockNotFound.mockClear();
  });

  it('resolves the Tenant profile once and wraps children inside CustomerWebShell in browse mode', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await CustomerRouteLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="customer-child">Nội dung dịch vụ</div>,
    });
    const { container } = render(ui);

    expect(mockFetchTenantProfile).toHaveBeenCalledWith('pk-alpha');
    expect(screen.getByTestId('customer-child')).toHaveTextContent('Nội dung dịch vụ');
    expect(screen.getByRole('link', { name: 'Phòng khám Alpha' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('navigation', { name: 'Điều hướng khách hàng' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Điều hướng nhanh' })).toBeInTheDocument();
    expect(container.querySelector('[data-customer-web-shell="true"]')).toHaveAttribute(
      'data-shell-mode',
      'browse'
    );
  });

  it('activates focused shell mode on Reception Point check-in routes', async () => {
    mockUsePathname.mockReturnValue('/pk-alpha/check-in');
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await CustomerRouteLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="check-in-child">Check-in</div>,
    });
    const { container } = render(ui);

    expect(container.querySelector('[data-customer-web-shell="true"]')).toHaveAttribute(
      'data-shell-mode',
      'focused'
    );
    expect(screen.getByRole('navigation', { name: 'Điều hướng ngữ cảnh' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Điều hướng nhanh' })).not.toBeInTheDocument();
  });

  it('invokes notFound() when Tenant profile lookup returns HTTP 404', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    await expect(
      CustomerRouteLayout({
        params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
        children: <div>Child</div>,
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders DiscoveryUnavailable when Tenant profile lookup fails with a non-404 status', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.',
    });

    const ui = await CustomerRouteLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="customer-child">Child</div>,
    });
    render(ui);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể mở trang đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến nền tảng đặt lịch. Vui lòng thử lại sau.'
    );
    expect(screen.queryByTestId('customer-child')).not.toBeInTheDocument();
  });
});
