import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BuildingComplex, LayoutDashboard, Shield } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { PortalShell, type PortalNavGroup } from './portal-shell';

const TEST_GROUPS: PortalNavGroup[] = [
  {
    id: 'primary',
    label: 'Chính',
    items: [
      {
        id: 'overview',
        href: '/portal',
        label: 'Tổng quan',
        icon: LayoutDashboard,
        active: true,
      },
      {
        id: 'tenants',
        href: '/portal/tenants',
        label: 'Cơ sở',
        icon: BuildingComplex,
        badge: 3,
        badgeDataAttr: true,
      },
      {
        id: 'upcoming',
        href: '/portal/upcoming',
        label: 'Báo cáo nâng cao',
        icon: Shield,
        disabled: true,
      },
    ],
  },
];

function CollapsibleHarness() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <PortalShell
      asideLabel="Điều hướng cổng kiểm thử"
      navLabel="Menu chính"
      navGroups={TEST_GROUPS}
      variant="operational"
      collapsible
      collapsed={collapsed}
      onToggleCollapse={() => setCollapsed((prev) => !prev)}
      railHeader={({ collapsed: isCollapsed }) =>
        !isCollapsed ? <span>Cổng kiểm thử</span> : null
      }
      railFooter={() => <Button type="button">Đăng xuất</Button>}
    >
      <div>Nội dung chính</div>
    </PortalShell>
  );
}

describe('PortalShell', () => {
  it('renders a SkipLink with two-color focus indicator targeting #main-content in expanded and collapsed states', async () => {
    const user = userEvent.setup();
    render(<CollapsibleHarness />);

    const assertTwoColorSkipLink = () => {
      const skipLink = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
      const tokens = skipLink.className.split(/\s+/);
      expect(skipLink).toHaveAttribute('href', '#main-content');
      expect(tokens).toContain('focus:outline-2');
      expect(tokens).toContain('focus:outline-offset-2');
      expect(tokens).toContain('focus:outline-nt-focus-ring');
      expect(tokens).toContain('focus:shadow-nt-skip-link-focus');
      expect(tokens).not.toContain('focus:outline-none');
      expect(tokens).not.toContain('focus:outline-nt-focus-ring-inverse');
      expect(skipLink.className).not.toContain('focus:ring-');
    };

    assertTwoColorSkipLink();

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');

    const aside = screen.getByLabelText('Điều hướng cổng kiểm thử');
    expect(aside.tagName).toBe('ASIDE');
    expect(aside).toHaveAttribute('data-collapsed', 'false');

    await user.click(screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' }));
    expect(aside).toHaveAttribute('data-collapsed', 'true');
    assertTwoColorSkipLink();
  });

  it('keeps collapsed nav link labels in the DOM via sr-only and omits aria-disabled on generic spans', async () => {
    const user = userEvent.setup();
    render(<CollapsibleHarness />);

    // Disabled item never uses invalid aria-disabled on a generic <span>
    expect(document.querySelector('span[aria-disabled="true"]')).toBeNull();
    expect(screen.getByText('Báo cáo nâng cao')).toBeInTheDocument();
    expect(screen.getByText('(Sắp ra mắt)')).toHaveClass('sr-only');

    await user.click(screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' }));

    const overviewLink = screen.getByRole('link', { name: 'Tổng quan' });
    const overviewLabel = within(overviewLink).getByText('Tổng quan');
    expect(overviewLabel).toHaveClass('sr-only');

    const tenantsLink = screen.getByRole('link', { name: 'Cơ sở' });
    expect(within(tenantsLink).getByText('Cơ sở')).toHaveClass('sr-only');
  });

  it('opens the mobile drawer, closes on Escape or backdrop click, and restores focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<CollapsibleHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    const drawerId = trigger.getAttribute('aria-controls');
    expect(drawerId).toBeTruthy();

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const drawer = screen.getByRole('dialog', { name: 'Điều hướng cổng kiểm thử' });
    expect(drawer).toHaveAttribute('id', drawerId);
    expect(within(drawer).getByRole('link', { name: 'Tổng quan' })).toBeInTheDocument();

    // Escape closes the drawer and returns focus to the trigger button
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    // Backdrop click also closes the drawer and returns focus to the trigger button
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByTestId('portal-drawer-backdrop'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('applies opaque inverse focus-visible outlines to dark-surface rail and drawer controls', async () => {
    const user = userEvent.setup();
    render(<CollapsibleHarness />);

    const collapseButton = screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' });
    const mobileTrigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    const railLink = screen.getByRole('link', { name: 'Tổng quan' });

    for (const control of [collapseButton, mobileTrigger, railLink]) {
      expect(control.className).toContain('focus-visible:outline-2');
      expect(control.className).toContain('focus-visible:outline-offset-2');
      expect(control.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
      expect(control.className).not.toContain('focus-visible:outline-none');
      expect(control.className).not.toContain('focus-visible:ring-');
    }

    await user.click(mobileTrigger);
    const mobileClose = screen.getByRole('button', { name: 'Đóng menu điều hướng' });
    expect(mobileClose.className).toContain('focus-visible:outline-2');
    expect(mobileClose.className).toContain('focus-visible:outline-offset-2');
    expect(mobileClose.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
  });

  it('traps Tab and Shift+Tab inside the mobile drawer, hides <main> from AT, and forwards data-mode', async () => {
    const user = userEvent.setup();
    render(
      <PortalShell
        asideLabel="Điều hướng cổng kiểm thử"
        navLabel="Menu chính"
        navGroups={TEST_GROUPS}
        variant="operational"
        dataMode="operational"
        railHeader={() => <span>Cổng kiểm thử</span>}
        railFooter={() => <Button type="button">Đăng xuất</Button>}
      >
        <Button type="button">Thao tác trong main</Button>
      </PortalShell>
    );

    const mainButton = screen.getByRole('button', { name: 'Thao tác trong main' });
    const mainEl = screen.getByRole('main');
    const trigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });

    await user.click(trigger);

    const drawer = screen.getByRole('dialog', { name: 'Điều hướng cổng kiểm thử' });
    expect(drawer).toHaveAttribute('data-mode', 'operational');
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(mainEl.closest('[aria-hidden="true"]')).not.toBeNull();

    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(drawer.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(mainButton);
    }

    for (let i = 0; i < 6; i += 1) {
      await user.tab({ shift: true });
      expect(drawer.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(mainButton);
    }
  });

  it('closes the mobile drawer on link navigation without stealing focus back to the trigger', async () => {
    const user = userEvent.setup();
    render(<CollapsibleHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    await user.click(trigger);

    const drawer = screen.getByRole('dialog', { name: 'Điều hướng cổng kiểm thử' });
    const navLink = within(drawer).getByRole('link', { name: 'Tổng quan' });
    await user.click(navLink);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).not.toHaveFocus();
  });

  it('hides SkipLink, desktop rail, mobile header bar, drawer, and topBanner during print', async () => {
    const user = userEvent.setup();
    render(
      <PortalShell
        asideLabel="Điều hướng cổng kiểm thử"
        navLabel="Menu chính"
        navGroups={TEST_GROUPS}
        variant="operational"
        topBanner={<div data-testid="portal-top-banner">Biểu ngữ hệ thống</div>}
        railHeader={() => <span>Cổng kiểm thử</span>}
        railFooter={() => <Button type="button">Đăng xuất</Button>}
      >
        <div>Nội dung chính</div>
      </PortalShell>
    );

    expect(screen.getByRole('link', { name: 'Chuyển đến nội dung chính' })).toHaveClass(
      'print:hidden'
    );
    expect(screen.getByLabelText('Điều hướng cổng kiểm thử')).toHaveClass('print:hidden');

    const mobileTrigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    expect(mobileTrigger.parentElement).toHaveClass('print:hidden');

    const topBanner = screen.getByTestId('portal-top-banner');
    expect(topBanner.parentElement).toHaveClass('print:hidden');

    await user.click(mobileTrigger);
    expect(screen.getByRole('dialog', { name: 'Điều hướng cổng kiểm thử' })).toHaveClass(
      'print:hidden'
    );
    expect(screen.getByTestId('portal-drawer-backdrop')).toHaveClass('print:hidden');
  });

  it('applies Platform Governance surface tokens when variant="platform"', () => {
    const { container } = render(
      <PortalShell
        asideLabel="Điều hướng quản trị nền tảng"
        navLabel="Điều hướng nền tảng"
        navGroups={TEST_GROUPS}
        variant="platform"
        expandedWidthClassName="w-60"
        railHeader={() => <span>Quản trị nền tảng</span>}
        railFooter={() => <Button type="button">Đăng xuất</Button>}
      >
        <div>Nội dung nền tảng</div>
      </PortalShell>
    );

    expect(container.firstElementChild).toHaveClass('bg-nt-platform-canvas');
    const aside = screen.getByLabelText('Điều hướng quản trị nền tảng');
    expect(aside).toHaveClass('bg-nt-platform-rail', 'w-60');
    expect(screen.getByRole('link', { name: 'Tổng quan' })).toHaveClass('bg-nt-platform-accent');
    expect(screen.getByRole('main')).toHaveClass('p-4', 'sm:p-6');
    expect(document.querySelector('[data-pending-badge="true"]')).toHaveTextContent('3');
  });
});
