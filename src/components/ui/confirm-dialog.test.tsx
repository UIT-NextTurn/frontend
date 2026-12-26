import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from './button';
import { ConfirmDialog } from './confirm-dialog';

function ConfirmDialogHarness({
  isPending = false,
  confirmDisabled = false,
  onConfirm = jest.fn(),
}: {
  isPending?: boolean;
  confirmDisabled?: boolean;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Button type="button" onClick={() => setOpen(true)}>
        Mở xác nhận
      </Button>
      <Button type="button">Nút nền ngoài</Button>
      <ConfirmDialog
        open={open}
        onCancel={() => setOpen(false)}
        onConfirm={onConfirm}
        title="Xóa bản ghi"
        description="Bản ghi sẽ bị gỡ khỏi danh sách đang hoạt động."
        confirmLabel="Xác nhận xóa"
        variant="destructive"
        isPending={isPending}
        confirmDisabled={confirmDisabled}
      />
    </div>
  );
}

describe('ConfirmDialog', () => {
  it('renders unique aria-labelledby/aria-describedby IDs, traps Tab focus, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<ConfirmDialogHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở xác nhận' });
    const outsideButton = screen.getByRole('button', { name: 'Nút nền ngoài' });
    await user.click(trigger);

    const dialog = screen.getByRole('alertdialog', { name: 'Xóa bản ghi' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription('Bản ghi sẽ bị gỡ khỏi danh sách đang hoạt động.');

    const labelledBy = dialog.getAttribute('aria-labelledby');
    const describedBy = dialog.getAttribute('aria-describedby');
    expect(labelledBy).toBeTruthy();
    expect(describedBy).toBeTruthy();
    expect(labelledBy).not.toBe('nt-confirm-dialog-title');
    expect(describedBy).not.toBe('nt-confirm-dialog-description');

    // Initial focus moves to the confirm button.
    const confirmButton = screen.getByRole('button', { name: 'Xác nhận xóa' });
    expect(document.activeElement).toBe(confirmButton);

    // Tab and Shift+Tab remain trapped within the alertdialog.
    for (let i = 0; i < 4; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Pressing Escape dismisses and restores focus to trigger.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('blocks Escape dismissal while isPending is true', async () => {
    const user = userEvent.setup();
    render(<ConfirmDialogHarness isPending />);

    await user.click(screen.getByRole('button', { name: 'Mở xác nhận' }));
    expect(screen.getByRole('alertdialog', { name: 'Xóa bản ghi' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('alertdialog', { name: 'Xóa bản ghi' })).toBeInTheDocument();
  });

  it('activates the focused confirm button on Enter', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    render(<ConfirmDialogHarness onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Mở xác nhận' }));
    const confirmButton = screen.getByRole('button', { name: 'Xác nhận xóa' });
    expect(document.activeElement).toBe(confirmButton);

    await user.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('focuses cancel and prevents Enter from confirming when confirmDisabled is true', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    render(<ConfirmDialogHarness confirmDisabled onConfirm={onConfirm} />);

    await user.click(screen.getByRole('button', { name: 'Mở xác nhận' }));
    const cancelButton = screen.getByRole('button', { name: 'Hủy' });
    const confirmButton = screen.getByRole('button', { name: 'Xác nhận xóa' });
    expect(confirmButton).toBeDisabled();
    expect(document.activeElement).toBe(cancelButton);

    await user.keyboard('{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('assigns distinct IDs when multiple ConfirmDialog instances are rendered', () => {
    render(
      <>
        <ConfirmDialog
          open
          onCancel={jest.fn()}
          onConfirm={jest.fn()}
          title="Hộp thoại 1"
          description="Mô tả 1"
          confirmLabel="Đồng ý 1"
        />
        <ConfirmDialog
          open
          onCancel={jest.fn()}
          onConfirm={jest.fn()}
          title="Hộp thoại 2"
          description="Mô tả 2"
          confirmLabel="Đồng ý 2"
        />
      </>
    );

    const dialogs = screen.getAllByRole('alertdialog', { hidden: true });
    expect(dialogs).toHaveLength(2);
    expect(dialogs[0].getAttribute('aria-labelledby')).not.toBe(
      dialogs[1].getAttribute('aria-labelledby')
    );
    expect(dialogs[0].getAttribute('aria-describedby')).not.toBe(
      dialogs[1].getAttribute('aria-describedby')
    );
  });
});
