import { render, screen } from '@testing-library/react';

import CounterLoading from './[tenantSlug]/counter/loading';
import TenantCustomerLoading from './[tenantSlug]/loading';
import TenantAdminLoading from './[tenantSlug]/tenant/loading';
import AdminConsoleLoading from './admin/(console)/loading';

describe('Route-segment loading boundaries', () => {
  it('renders Customer route loading boundary with customer surface tokens and status semantics', () => {
    const { container } = render(<TenantCustomerLoading />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải trang dịch vụ...');
    expect(container.querySelector('.bg-nt-customer-canvas')).toBeInTheDocument();
    expect(container.querySelector('.bg-nt-customer-card')).toBeInTheDocument();
    expect(container.querySelectorAll('.motion-safe\\:animate-pulse').length).toBeGreaterThan(0);
  });

  it('renders Counter route loading boundary with board skeleton and operational tokens', () => {
    const { container } = render(<CounterLoading />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải bảng điều phối quầy...');
    expect(container.querySelector('[data-mode="operational"]')).toBeInTheDocument();
    expect(container.querySelectorAll('.motion-safe\\:animate-pulse').length).toBeGreaterThan(10);
  });

  it('renders Tenant Admin route loading boundary with KPI and table skeletons', () => {
    const { container } = render(<TenantAdminLoading />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải cổng quản trị cơ sở...');
    expect(container.querySelector('[data-mode="operational"]')).toBeInTheDocument();
    expect(container.querySelectorAll('.motion-safe\\:animate-pulse').length).toBeGreaterThan(10);
  });

  it('renders Platform Governance route loading boundary with platform surface tokens', () => {
    const { container } = render(<AdminConsoleLoading />);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải cổng quản trị nền tảng...');
    expect(container.querySelector('.bg-nt-platform-surface')).toBeInTheDocument();
    expect(container.querySelectorAll('.motion-safe\\:animate-pulse').length).toBeGreaterThan(10);
  });
});
