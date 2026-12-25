import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { SlideOverDrawer } from './slide-over-drawer';

function SlideOverDrawerHarness({
  description,
  isDirty = false,
  preventClose = false,
  onCloseSpy,
}: {
  description?: string;
  isDirty?: boolean;
  preventClose?: boolean;
  onCloseSpy?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('Khám tổng quát');

  const handleClose = () => {
    setOpen(false);
    onCloseSpy?.();
  };

  return (
    <div>
      <Button type="button" onClick={() => setOpen(true)}>
        Mở bảng cài đặt
      </Button>
      <Button type="button">Nút bên ngoài bảng</Button>
      <SlideOverDrawer
        open={open}
        onClose={handleClose}
        isDirty={isDirty}
        preventClose={preventClose}
        title="Chỉnh sửa dịch vụ"
        description={description}
        footer={({ requestClose }) => (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={preventClose}
              onClick={requestClose}
            >
              Hủy
            </Button>
            <Button type="button" onClick={handleClose}>
              Lưu thay đổi
            </Button>
          </>
        )}
      >
        <input
          aria-label="Tên dịch vụ"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </SlideOverDrawer>
    </div>
  );
}

describe('SlideOverDrawer', () => {
  it('binds programmatic aria-labelledby and aria-describedby, traps Tab focus, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<SlideOverDrawerHarness description="Cập nhật thông tin hiển thị của dịch vụ." />);

    const trigger = screen.getByRole('button', { name: 'Mở bảng cài đặt' });
    const outsideButton = screen.getByRole('button', { name: 'Nút bên ngoài bảng' });
    await user.click(trigger);

    const drawer = screen.getByRole('dialog', { name: 'Chỉnh sửa dịch vụ' });
    expect(drawer).toBeInTheDocument();
    expect(drawer).toHaveAccessibleDescription('Cập nhật thông tin hiển thị của dịch vụ.');
    expect(drawer.getAttribute('aria-labelledby')).toBeTruthy();
    expect(drawer.getAttribute('aria-describedby')).toBeTruthy();

    for (let i = 0; i < 5; i += 1) {
      await user.tab();
      expect(drawer.contains(document.activeElement)).toBe(true);
      expect(document.activeElement).not.toBe(outsideButton);
    }

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);
  });

  it('still binds aria-describedby programmatically when description prop is omitted', async () => {
    const user = userEvent.setup();
    render(<SlideOverDrawerHarness />);

    await user.click(screen.getByRole('button', { name: 'Mở bảng cài đặt' }));

    const drawer = screen.getByRole('dialog', { name: 'Chỉnh sửa dịch vụ' });
    expect(drawer.getAttribute('aria-labelledby')).toBeTruthy();
    expect(drawer.getAttribute('aria-describedby')).toBeTruthy();
    expect(drawer).toHaveAccessibleDescription('Chỉnh sửa dịch vụ');
  });

  it('opens ConfirmDialog before discarding when isDirty is true and preserves inputs on cancel', async () => {
    const user = userEvent.setup();
    const onCloseSpy = jest.fn();
    render(<SlideOverDrawerHarness isDirty onCloseSpy={onCloseSpy} />);

    await user.click(screen.getByRole('button', { name: 'Mở bảng cài đặt' }));
    const input = screen.getByLabelText('Tên dịch vụ');
    await user.clear(input);
    await user.type(input, 'Khám tim mạch');

    // Triggering beforeunload while open & dirty should call preventDefault.
    const unloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    // Pressing Escape opens warning ConfirmDialog instead of closing immediately.
    await user.keyboard('{Escape}');
    const alertDialog = await screen.findByRole('alertdialog');
    expect(alertDialog).toHaveTextContent('Bỏ các thay đổi chưa lưu?');
    expect(onCloseSpy).not.toHaveBeenCalled();

    // Choosing "Tiếp tục chỉnh sửa" keeps the drawer open with inputs intact.
    await user.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('dialog', { name: 'Chỉnh sửa dịch vụ' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tên dịch vụ')).toHaveValue('Khám tim mạch');

    // Clicking footer Cancel also opens ConfirmDialog; confirming closes the drawer.
    await user.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(onCloseSpy).toHaveBeenCalledTimes(1);
  });

  it('blocks Escape, header close, and footer Cancel while preventClose is true', async () => {
    const user = userEvent.setup();
    const onCloseSpy = jest.fn();
    render(<SlideOverDrawerHarness preventClose isDirty onCloseSpy={onCloseSpy} />);

    await user.click(screen.getByRole('button', { name: 'Mở bảng cài đặt' }));
    expect(screen.getByRole('dialog', { name: 'Chỉnh sửa dịch vụ' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Đóng bảng chi tiết' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hủy' })).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Chỉnh sửa dịch vụ' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onCloseSpy).not.toHaveBeenCalled();
  });
});
