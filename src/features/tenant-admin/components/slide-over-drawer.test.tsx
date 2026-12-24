import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from '@/components/ui/button';

import { SlideOverDrawer } from './slide-over-drawer';

function SlideOverDrawerHarness({ description }: { description?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Button type="button" onClick={() => setOpen(true)}>
        Mở bảng cài đặt
      </Button>
      <Button type="button">Nút bên ngoài bảng</Button>
      <SlideOverDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Chỉnh sửa dịch vụ"
        description={description}
        footer={
          <Button type="button" onClick={() => setOpen(false)}>
            Lưu thay đổi
          </Button>
        }
      >
        <input aria-label="Tên dịch vụ" defaultValue="Khám tổng quát" />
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
});
