import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from './button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './dialog';
import { PortalContainerProvider } from './portal-container-context';

function TestDialogHarness({
  preventClose = false,
  role = 'dialog',
}: {
  preventClose?: boolean;
  role?: 'dialog' | 'alertdialog';
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && preventClose) {
            return;
          }
          setOpen(nextOpen);
        }}
      >
        <DialogTrigger asChild>
          <Button type="button">Mở hộp thoại</Button>
        </DialogTrigger>
        <DialogContent role={role} preventClose={preventClose}>
          <DialogHeader>
            <DialogTitle>Tiêu đề hộp thoại</DialogTitle>
            <DialogDescription>Mô tả chi tiết hộp thoại.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary">
              Hành động phụ
            </Button>
            <Button type="button">Xác nhận</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Button type="button">Nút bên ngoài</Button>
    </div>
  );
}

describe('Dialog primitive', () => {
  it('traps focus, restores focus to trigger on Escape close, locks body scroll, and renders 44px close button', async () => {
    const user = userEvent.setup();
    render(<TestDialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở hộp thoại' });
    const outsideButton = screen.getByRole('button', { name: 'Nút bên ngoài' });
    await user.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Tiêu đề hộp thoại' });
    expect(dialog).toBeInTheDocument();
    expect(dialog.className).toContain('z-50');
    expect(document.body).toHaveAttribute('data-scroll-locked');

    const closeButton = screen.getByRole('button', { name: 'Đóng' });
    expect(closeButton.className).toContain('h-11');
    expect(closeButton.className).toContain('w-11');
    expect(closeButton.className).toContain('focus-visible:outline-2');
    expect(closeButton.className).toContain('focus-visible:outline-offset-2');

    // Tab cycles inside dialog and never escapes to outside button.
    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }

    // Pressing Escape closes the dialog and restores focus to the trigger.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('supports role="alertdialog" and blocks Escape dismissal when preventClose is true', async () => {
    const user = userEvent.setup();
    render(<TestDialogHarness role="alertdialog" preventClose />);

    await user.click(screen.getByRole('button', { name: 'Mở hộp thoại' }));

    const alertDialog = screen.getByRole('alertdialog', { name: 'Tiêu đề hộp thoại' });
    expect(alertDialog).toBeInTheDocument();

    const closeButton = screen.getByRole('button', { name: 'Đóng' });
    expect(closeButton).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('constrains modal height with vertical scrolling by default and allows custom max-h overrides', () => {
    const { rerender } = render(
      <Dialog open>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hộp thoại cuộn</DialogTitle>
            <DialogDescription>Nội dung dài ở mức thu phóng 400%.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );

    const defaultDialog = screen.getByRole('dialog', { name: 'Hộp thoại cuộn' });
    expect(defaultDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(defaultDialog.className).toContain('overflow-y-auto');
    expect(defaultDialog.className).toContain('overscroll-contain');

    rerender(
      <Dialog open>
        <DialogContent className="max-h-[85vh]">
          <DialogHeader>
            <DialogTitle>Hộp thoại cuộn</DialogTitle>
            <DialogDescription>Nội dung dài ở mức thu phóng 400%.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );

    const overriddenDialog = screen.getByRole('dialog', { name: 'Hộp thoại cuộn' });
    expect(overriddenDialog.className).toContain('max-h-[85vh]');
    expect(overriddenDialog.className).not.toContain('max-h-[calc(100dvh-2rem)]');
  });

  it('portals to document.body by default when outside PortalContainerProvider', () => {
    const { container } = render(
      <div data-testid="app-root">
        <Dialog open>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Hộp thoại mặc định</DialogTitle>
              <DialogDescription>Gắn trực tiếp vào document.body.</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      </div>
    );

    const dialog = screen.getByRole('dialog', { name: 'Hộp thoại mặc định' });
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
  });

  it('portals into the nearest PortalContainerProvider host and hides sibling content while keeping themed ancestors exposed', async () => {
    function ScopedHarness() {
      const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);
      const [open, setOpen] = useState(false);

      return (
        <div data-tenant-slug="pk-alpha">
          <div data-tenant-theme="customer">
            <PortalContainerProvider container={portalHost}>
              <main data-testid="page-main">
                <Button type="button" onClick={() => setOpen(true)}>
                  Mở hộp thoại thương hiệu
                </Button>
                <Dialog open={open} onOpenChange={setOpen}>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Hộp thoại khách hàng</DialogTitle>
                      <DialogDescription>Kế thừa biến thương hiệu theo cơ sở.</DialogDescription>
                    </DialogHeader>
                  </DialogContent>
                </Dialog>
              </main>
            </PortalContainerProvider>
            <div data-customer-portal-root="" ref={setPortalHost} />
          </div>
        </div>
      );
    }

    const user = userEvent.setup();
    const { container } = render(<ScopedHarness />);

    await user.click(screen.getByRole('button', { name: 'Mở hộp thoại thương hiệu' }));

    const tenantWrapper = container.querySelector('[data-tenant-slug="pk-alpha"]');
    const themeWrapper = container.querySelector('[data-tenant-theme="customer"]');
    const portalRoot = container.querySelector('[data-customer-portal-root]');
    const pageMain = screen.getByTestId('page-main');
    const dialog = screen.getByRole('dialog', { name: 'Hộp thoại khách hàng' });

    expect(portalRoot).not.toBeNull();
    expect(portalRoot?.contains(dialog)).toBe(true);
    expect(themeWrapper?.contains(dialog)).toBe(true);
    expect(tenantWrapper?.contains(dialog)).toBe(true);

    // Radix hideOthers keeps ancestor chain exposed while hiding sibling main content.
    expect(tenantWrapper).not.toHaveAttribute('aria-hidden', 'true');
    expect(themeWrapper).not.toHaveAttribute('aria-hidden', 'true');
    expect(portalRoot).not.toHaveAttribute('aria-hidden', 'true');
    expect(pageMain).toHaveAttribute('aria-hidden', 'true');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(pageMain).not.toHaveAttribute('aria-hidden', 'true');
  });

  it('allows explicit container prop to override context and container={null} to fall back to document.body', () => {
    const customHost = document.createElement('div');
    customHost.setAttribute('data-custom-host', 'true');
    document.body.appendChild(customHost);

    try {
      function OverrideHarness({ explicitContainer }: { explicitContainer: HTMLElement | null }) {
        const [contextHost, setContextHost] = useState<HTMLDivElement | null>(null);

        return (
          <div data-tenant-theme="customer">
            <PortalContainerProvider container={contextHost}>
              <Dialog open>
                <DialogContent container={explicitContainer}>
                  <DialogHeader>
                    <DialogTitle>Hộp thoại ghi đè</DialogTitle>
                    <DialogDescription>Kiểm tra container truyền trực tiếp.</DialogDescription>
                  </DialogHeader>
                </DialogContent>
              </Dialog>
            </PortalContainerProvider>
            <div data-customer-portal-root="" ref={setContextHost} />
          </div>
        );
      }

      const { rerender, container } = render(<OverrideHarness explicitContainer={customHost} />);
      const overriddenDialog = screen.getByRole('dialog', { name: 'Hộp thoại ghi đè' });
      expect(customHost.contains(overriddenDialog)).toBe(true);
      expect(
        container.querySelector('[data-customer-portal-root]')?.contains(overriddenDialog)
      ).toBe(false);

      rerender(<OverrideHarness explicitContainer={null} />);
      const bodyDialog = screen.getByRole('dialog', { name: 'Hộp thoại ghi đè' });
      expect(bodyDialog.parentElement).toBe(document.body);
    } finally {
      customHost.remove();
    }
  });

  it('stacks nested dialogs inside the scoped portal host, hides the outer sheet while nested is open, and restores aria-hidden on close', async () => {
    function NestedDialogsHarness() {
      const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);
      const [outerOpen, setOuterOpen] = useState(false);
      const [innerOpen, setInnerOpen] = useState(false);

      return (
        <div data-tenant-slug="pk-alpha">
          <div data-tenant-theme="customer">
            <PortalContainerProvider container={portalHost}>
              <main data-testid="nested-main">
                <Button type="button" onClick={() => setOuterOpen(true)}>
                  Mở hộp thoại ngoài
                </Button>
                <Dialog open={outerOpen} onOpenChange={setOuterOpen}>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Hộp thoại hủy lịch</DialogTitle>
                      <DialogDescription>Xác nhận hủy lịch hẹn.</DialogDescription>
                    </DialogHeader>
                    <Button type="button" onClick={() => setInnerOpen(true)}>
                      Xác minh bằng email
                    </Button>
                    <Dialog open={innerOpen} onOpenChange={setInnerOpen}>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Xác minh OTP</DialogTitle>
                          <DialogDescription>Nhập mã xác minh từ email.</DialogDescription>
                        </DialogHeader>
                      </DialogContent>
                    </Dialog>
                  </DialogContent>
                </Dialog>
              </main>
            </PortalContainerProvider>
            <div data-customer-portal-root="" ref={setPortalHost} />
          </div>
        </div>
      );
    }

    const user = userEvent.setup();
    const { container } = render(<NestedDialogsHarness />);

    await user.click(screen.getByRole('button', { name: 'Mở hộp thoại ngoài' }));
    const outerDialog = screen.getByRole('dialog', { name: 'Hộp thoại hủy lịch' });
    const portalRoot = container.querySelector('[data-customer-portal-root]');
    expect(portalRoot?.contains(outerDialog)).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Xác minh bằng email' }));

    const innerDialog = screen.getByRole('dialog', { name: 'Xác minh OTP' });
    expect(portalRoot?.contains(innerDialog)).toBe(true);
    expect(innerDialog).not.toHaveAttribute('aria-hidden', 'true');
    expect(outerDialog).toHaveAttribute('aria-hidden', 'true');
    expect(portalRoot).not.toHaveAttribute('aria-hidden', 'true');

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Xác minh OTP' })).not.toBeInTheDocument();
    });
    expect(outerDialog).not.toHaveAttribute('aria-hidden', 'true');
  });
});
