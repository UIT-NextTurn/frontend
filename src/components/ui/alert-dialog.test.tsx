import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from './alert-dialog';
import { Button } from './button';

function TestAlertDialogHarness({ preventClose = false }: { preventClose?: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <AlertDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && preventClose) {
            return;
          }
          setOpen(nextOpen);
        }}
      >
        <AlertDialogTrigger asChild>
          <Button type="button">Mở cảnh báo</Button>
        </AlertDialogTrigger>
        <AlertDialogContent preventClose={preventClose}>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận thao tác</AlertDialogTitle>
            <AlertDialogDescription>
              Hành động này sẽ cập nhật trạng thái ngay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button type="button" variant="secondary" disabled={preventClose}>
                Hủy
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button type="button" disabled={preventClose}>
                Đồng ý
              </Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Button type="button">Nút ngoài cảnh báo</Button>
    </div>
  );
}

describe('AlertDialog primitive', () => {
  it('binds aria-labelledby and aria-describedby, traps Tab focus, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<TestAlertDialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở cảnh báo' });
    const outsideButton = screen.getByRole('button', { name: 'Nút ngoài cảnh báo' });
    await user.click(trigger);

    const dialog = screen.getByRole('alertdialog', { name: 'Xác nhận thao tác' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription('Hành động này sẽ cập nhật trạng thái ngay.');

    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent('Xác nhận thao tác');
    expect(document.getElementById(describedBy!)).toHaveTextContent(
      'Hành động này sẽ cập nhật trạng thái ngay.'
    );

    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('blocks Escape dismissal via onEscapeKeyDown when preventClose is true', async () => {
    const user = userEvent.setup();
    render(<TestAlertDialogHarness preventClose />);

    await user.click(screen.getByRole('button', { name: 'Mở cảnh báo' }));
    expect(screen.getByRole('alertdialog', { name: 'Xác nhận thao tác' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog', { name: 'Xác nhận thao tác' })).toBeInTheDocument();
  });

  it('constrains alert dialog height with vertical scrolling by default and allows custom max-h overrides', () => {
    const { rerender } = render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cảnh báo dài</AlertDialogTitle>
            <AlertDialogDescription>Nội dung cảnh báo ở 320x256px.</AlertDialogDescription>
          </AlertDialogHeader>
        </AlertDialogContent>
      </AlertDialog>
    );

    const defaultDialog = screen.getByRole('alertdialog', { name: 'Cảnh báo dài' });
    expect(defaultDialog.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(defaultDialog.className).toContain('overflow-y-auto');
    expect(defaultDialog.className).toContain('overscroll-contain');

    rerender(
      <AlertDialog open>
        <AlertDialogContent className="max-h-[80vh]">
          <AlertDialogHeader>
            <AlertDialogTitle>Cảnh báo dài</AlertDialogTitle>
            <AlertDialogDescription>Nội dung cảnh báo ở 320x256px.</AlertDialogDescription>
          </AlertDialogHeader>
        </AlertDialogContent>
      </AlertDialog>
    );

    const overriddenDialog = screen.getByRole('alertdialog', { name: 'Cảnh báo dài' });
    expect(overriddenDialog.className).toContain('max-h-[80vh]');
    expect(overriddenDialog.className).not.toContain('max-h-[calc(100dvh-2rem)]');
  });
});
