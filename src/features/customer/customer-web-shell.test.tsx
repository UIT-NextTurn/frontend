import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PortalContainerProvider } from '@/components/ui/portal-container-context';

import { CustomerWebShell } from './customer-web-shell';
import { CustomerMainSurface } from './customer-web-shell-context';

const mockUsePathname = jest.fn<string | null, []>();
const mockUseSearchParams = jest.fn<URLSearchParams | null, []>();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useSearchParams: () => mockUseSearchParams(),
}));

describe('CustomerWebShell', () => {
  beforeEach(() => {
    mockUsePathname.mockReset();
    mockUsePathname.mockReturnValue('/pk-alpha');
    mockUseSearchParams.mockReset();
    mockUseSearchParams.mockReturnValue(new URLSearchParams());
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
    ['/pk-alpha/account', 'Tài khoản'],
  ])(
    'highlights %s as the active destination on browse routes in both desktop and mobile navigation',
    (pathname, activeLabel) => {
      mockUsePathname.mockReturnValue(pathname);

      const { container } = render(
        <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
          <div>Nội dung</div>
        </CustomerWebShell>
      );

      expect(container.querySelector('[data-customer-web-shell="true"]')).toHaveAttribute(
        'data-shell-mode',
        'browse'
      );

      const desktopNav = screen.getByRole('navigation', { name: 'Điều hướng khách hàng' });
      const mobileNav = screen.getByRole('navigation', { name: 'Điều hướng nhanh' });
      expect(
        screen.queryByRole('navigation', { name: 'Điều hướng ngữ cảnh' })
      ).not.toBeInTheDocument();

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

  it.each([
    [
      '/pk-alpha/check-in',
      'Phiếu thứ tự',
      'Phiếu thứ tự',
      '/pk-alpha/tickets/recover',
      'Điểm tiếp đón',
    ],
    [
      '/pk-alpha/tickets/A-001',
      'Phiếu thứ tự',
      'Phiếu thứ tự',
      '/pk-alpha/tickets/recover',
      'Theo dõi phiếu',
    ],
    ['/pk-alpha/appointments/lookup', 'Đặt lịch', 'Đặt lịch', '/pk-alpha/book', 'Tra cứu lịch hẹn'],
    [
      '/pk-alpha/appointments/APT-20261220-0001',
      'Đặt lịch',
      'Đặt lịch',
      '/pk-alpha/book',
      'Chi tiết lịch hẹn',
    ],
    [
      '/pk-alpha/feedback/tok-1',
      'Phiếu thứ tự',
      'Phiếu thứ tự',
      '/pk-alpha/tickets/recover',
      'Đánh giá',
    ],
  ])(
    'renders focused shell mode on %s with active desktop tab %s, contextual mobile sub-header, and no bottom bar',
    (pathname, activeDesktopLabel, backLabel, backHref, contextLabel) => {
      mockUsePathname.mockReturnValue(pathname);

      const { container } = render(
        <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
          <div>Nội dung tập trung</div>
        </CustomerWebShell>
      );

      const shellRoot = container.querySelector('[data-customer-web-shell="true"]');
      expect(shellRoot).toHaveAttribute('data-shell-mode', 'focused');

      const desktopNav = screen.getByRole('navigation', { name: 'Điều hướng khách hàng' });
      const activeDesktopLink = within(desktopNav).getByRole('link', { name: activeDesktopLabel });
      expect(activeDesktopLink).toHaveAttribute('aria-current', 'page');

      expect(
        screen.queryByRole('navigation', { name: 'Điều hướng nhanh' })
      ).not.toBeInTheDocument();

      const contextualNav = screen.getByRole('navigation', { name: 'Điều hướng ngữ cảnh' });
      const backLink = within(contextualNav).getByRole('link', { name: backLabel });
      expect(backLink).toHaveAttribute('href', backHref);
      expect(backLink.className).toContain('min-h-[44px]');
      expect(within(contextualNav).getByText(contextLabel)).toBeInTheDocument();

      const mainEl = screen.getByRole('main');
      expect(mainEl.className).not.toContain('pb-24');
      expect(
        document.documentElement.style.getPropertyValue('--nt-customer-bottom-bar-height')
      ).toBe('0px');
    }
  );

  it('bypasses navigation chrome when ?presentation=widget is present in search params', () => {
    mockUsePathname.mockReturnValue('/pk-alpha/appointments/APT-20261220-0001');
    mockUseSearchParams.mockReturnValue(new URLSearchParams('presentation=widget&created=1'));

    render(
      <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
        <CustomerMainSurface data-testid="widget-query-child">
          Widget Confirmation
        </CustomerMainSurface>
      </CustomerWebShell>
    );

    expect(screen.getByTestId('widget-query-child').tagName).toBe('MAIN');
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Chuyển đến nội dung chính' })
    ).not.toBeInTheDocument();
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

  it('mounts a sibling [data-customer-portal-root] inside CustomerWebShell and portals dialogs inside [data-tenant-theme="customer"]', async () => {
    const { container } = render(
      <div data-tenant-slug="pk-alpha">
        <CustomerWebShell tenantSlug="pk-alpha" tenantName="Phòng khám Alpha">
          <CustomerMainSurface>
            <Dialog open>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Chọn dịch vụ</DialogTitle>
                  <DialogDescription>Hộp thoại khách hàng trong vỏ web.</DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          </CustomerMainSurface>
        </CustomerWebShell>
      </div>
    );

    const dialog = await screen.findByRole('dialog', { name: 'Chọn dịch vụ' });
    const portalRoots = container.querySelectorAll('[data-customer-portal-root]');
    expect(portalRoots).toHaveLength(1);

    const portalRoot = portalRoots[0];
    const shellRoot = container.querySelector('[data-customer-web-shell="true"]');
    expect(portalRoot.parentElement).toBe(shellRoot);
    expect(portalRoot.contains(dialog)).toBe(true);
    expect(shellRoot?.querySelector('main')).toHaveAttribute('aria-hidden', 'true');
    expect(shellRoot?.querySelector('header')).toHaveAttribute('aria-hidden', 'true');
  });

  it('mounts a sibling [data-customer-portal-root] for standalone CustomerMainSurface and skips duplicating it inside an ancestor PortalContainerProvider', async () => {
    const { container } = render(
      <div data-tenant-slug="pk-alpha">
        <CustomerMainSurface data-testid="standalone-main">
          <Dialog open>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Đổi lịch hẹn</DialogTitle>
                <DialogDescription>Hộp thoại trong màn hình độc lập.</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </CustomerMainSurface>
      </div>
    );

    const dialog = await screen.findByRole('dialog', { name: 'Đổi lịch hẹn' });
    const portalRoots = container.querySelectorAll('[data-customer-portal-root]');
    expect(portalRoots).toHaveLength(1);
    const standaloneMain = screen.getByTestId('standalone-main');
    expect(portalRoots[0].contains(dialog)).toBe(true);
    expect(standaloneMain.contains(portalRoots[0])).toBe(false);
    expect(standaloneMain.parentElement).toHaveAttribute('data-tenant-theme', 'customer');
    expect(portalRoots[0].parentElement).toBe(standaloneMain.parentElement);
    expect(standaloneMain).toHaveAttribute('aria-hidden', 'true');

    // When an ancestor PortalContainerProvider already exists (e.g. WidgetShell),
    // CustomerMainSurface does not mount a nested [data-customer-portal-root].
    const externalHost = document.createElement('div');
    document.body.appendChild(externalHost);
    try {
      const scoped = render(
        <PortalContainerProvider container={externalHost}>
          <CustomerMainSurface data-testid="scoped-main">
            <Dialog open>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Hộp thoại nhúng</DialogTitle>
                  <DialogDescription>Dùng chung vùng cổng của vỏ nhúng.</DialogDescription>
                </DialogHeader>
              </DialogContent>
            </Dialog>
          </CustomerMainSurface>
        </PortalContainerProvider>
      );

      await waitFor(() => {
        expect(externalHost.contains(screen.getByRole('dialog', { name: 'Hộp thoại nhúng' }))).toBe(
          true
        );
      });
      expect(scoped.container.querySelectorAll('[data-customer-portal-root]')).toHaveLength(0);
    } finally {
      externalHost.remove();
    }
  });
});
