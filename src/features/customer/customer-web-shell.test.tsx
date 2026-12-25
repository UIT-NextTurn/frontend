import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CustomerWebShell } from './customer-web-shell';
import { CustomerMainSurface } from './customer-web-shell-context';

const mockUsePathname = jest.fn<string | null, []>();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

describe('CustomerWebShell', () => {
  beforeEach(() => {
    mockUsePathname.mockReset();
    mockUsePathname.mockReturnValue('/pk-alpha');
  });

  it('renders SkipLink as the first focusable element targeting <main id="main-content" tabIndex={-1}>', async () => {
    const user = userEvent.setup();

    render(
      <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
        <CustomerMainSurface>
          <h1>Nội dung chính</h1>
        </CustomerMainSurface>
      </CustomerWebShell>
    );

    await user.tab();
    const skipLink = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    expect(skipLink).toHaveFocus();
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(skipLink.className).toContain('focus:z-50');
    expect(skipLink.className).toContain('focus:outline-2');
    expect(skipLink.className).toContain('focus:outline-offset-2');
    expect(skipLink.className.split(/\s+/)).toContain('focus:outline-nt-focus-ring');
    expect(skipLink.className).not.toContain('focus:outline-nt-focus-ring-inverse');
    expect(skipLink.className).not.toContain('focus:outline-none');

    const mainLandmarks = screen.getAllByRole('main');
    expect(mainLandmarks).toHaveLength(1);
    expect(mainLandmarks[0]).toHaveAttribute('id', 'main-content');
    expect(mainLandmarks[0]).toHaveAttribute('tabindex', '-1');
    expect(mainLandmarks[0].className).toContain('pb-24');
    expect(mainLandmarks[0].className).toContain('sm:pb-0');
  });

  it('renders sticky top navigation, mobile bottom navigation, and all four Vietnamese destinations with encoded tenantSlug', () => {
    render(
      <CustomerWebShell tenantSlug="pk alpha/1" tenantName="Phòng khám Alpha">
        <div>Nội dung trang</div>
      </CustomerWebShell>
    );

    const brandLink = screen.getByRole('link', { name: 'Phòng khám Alpha' });
    expect(brandLink).toHaveAttribute('href', '/pk%20alpha%2F1');
    expect(brandLink.className).toContain('min-h-[44px]');

    const desktopNav = screen.getByRole('navigation', { name: 'Điều hướng khách hàng' });
    const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng nhanh' });

    for (const nav of [desktopNav, mobileNav]) {
      const servicesLink = within(nav).getByRole('link', { name: 'Dịch vụ' });
      const bookLink = within(nav).getByRole('link', { name: 'Đặt lịch' });
      const ticketsLink = within(nav).getByRole('link', { name: 'Phiếu thứ tự' });
      const accountLink = within(nav).getByRole('link', { name: 'Tài khoản' });

      expect(servicesLink).toHaveAttribute('href', '/pk%20alpha%2F1');
      expect(bookLink).toHaveAttribute('href', '/pk%20alpha%2F1/book');
      expect(ticketsLink).toHaveAttribute('href', '/pk%20alpha%2F1/tickets/recover');
      expect(accountLink).toHaveAttribute('href', '/pk%20alpha%2F1/account');

      const expectedMinHeight = nav === mobileNav ? 'min-h-[48px]' : 'min-h-[44px]';
      for (const link of [servicesLink, bookLink, ticketsLink, accountLink]) {
        expect(link.className).toContain(expectedMinHeight);
      }
    }

    expect(screen.getByText('Nội dung trang')).toBeInTheDocument();
  });

  it.each([
    ['/pk-alpha', 'Dịch vụ'],
    ['/pk-alpha/book', 'Đặt lịch'],
    ['/pk-alpha/tickets/recover', 'Phiếu thứ tự'],
    ['/pk-alpha/tickets/A-001', 'Phiếu thứ tự'],
    ['/pk-alpha/account', 'Tài khoản'],
  ])(
    'highlights %s as the active destination with tenant brand tokens',
    (pathname, activeLabel) => {
      mockUsePathname.mockReturnValue(pathname);

      render(
        <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
          <div>Nội dung</div>
        </CustomerWebShell>
      );

      const desktopNav = screen.getByRole('navigation', { name: 'Điều hướng khách hàng' });
      const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng nhanh' });

      for (const nav of [desktopNav, mobileNav]) {
        const activeLink = within(nav).getByRole('link', { name: activeLabel });
        expect(activeLink).toHaveAttribute('aria-current', 'page');
        expect(activeLink.className).toContain('bg-nt-tenant-brand');
        expect(activeLink.className).toContain('text-nt-tenant-brand-contrast');

        const otherLinks = within(nav)
          .getAllByRole('link')
          .filter((link) => link !== activeLink);
        for (const link of otherLinks) {
          expect(link).not.toHaveAttribute('aria-current');
        }
      }
    }
  );

  it('leaves all primary destinations inactive on non-tab routes such as feedback', () => {
    mockUsePathname.mockReturnValue('/pk-alpha/feedback/tok-1');

    render(
      <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
        <div>Đánh giá</div>
      </CustomerWebShell>
    );

    const desktopNav = screen.getByRole('navigation', { name: 'Điều hướng khách hàng' });
    for (const link of within(desktopNav).getAllByRole('link')) {
      expect(link).not.toHaveAttribute('aria-current');
    }
  });

  it('renders an optional safe tenant logo when provided', () => {
    const { container } = render(
      <CustomerWebShell
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        tenantLogo="https://cdn.example.com/pk-alpha.svg"
      >
        <div>Nội dung</div>
      </CustomerWebShell>
    );

    const logo = container.querySelector('img');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('src', 'https://cdn.example.com/pk-alpha.svg');
    expect(logo).toHaveAttribute('alt', '');
  });

  it('reserves bottom padding on mobile viewports on the <main> landmark so fixed bottom nav never obscures page actions', () => {
    const { container } = render(
      <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
        <div>Nội dung</div>
      </CustomerWebShell>
    );

    const shellRoot = container.querySelector('[data-customer-web-shell="true"]');
    expect(shellRoot).toHaveAttribute('data-tenant-theme', 'customer');

    const contentWrapper = container.querySelector('[data-customer-web-shell="true"] > main');
    expect(contentWrapper).not.toBeNull();
    expect(contentWrapper).toHaveAttribute('id', 'main-content');
    expect(contentWrapper).toHaveAttribute('tabindex', '-1');
    expect(contentWrapper?.className).toContain('pb-24');
    expect(contentWrapper?.className).toContain('sm:pb-0');
  });

  it('renders children directly without navigation chrome or SkipLink when presentation="widget" while keeping a single child <main>', () => {
    render(
      <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha" presentation="widget">
        <CustomerMainSurface data-testid="widget-child">Widget Content</CustomerMainSurface>
      </CustomerWebShell>
    );

    const widgetMain = screen.getByTestId('widget-child');
    expect(widgetMain.tagName).toBe('MAIN');
    expect(widgetMain).toHaveAttribute('data-tenant-theme', 'customer');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Chuyển đến nội dung chính' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Phòng khám Alpha' })).not.toBeInTheDocument();
  });
});
