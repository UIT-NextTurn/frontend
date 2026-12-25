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
});
