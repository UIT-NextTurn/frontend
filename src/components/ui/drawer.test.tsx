import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from './button';
import {
  Drawer,
  DrawerBody,
  DrawerCloseButton,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from './drawer';

function TestDrawerHarness({ preventClose = false }: { preventClose?: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <Drawer
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && preventClose) {
            return;
          }
          setOpen(nextOpen);
        }}
      >
        <DrawerTrigger asChild>
          <Button type="button">Mở ngăn kéo</Button>
        </DrawerTrigger>
        <DrawerContent preventClose={preventClose} showCloseButton={false}>
          <DrawerHeader>
            <div>
              <DrawerTitle>Chi tiết cơ sở</DrawerTitle>
              <DrawerDescription>Thông tin chi tiết</DrawerDescription>
            </div>
            <DrawerCloseButton disabled={preventClose} />
          </DrawerHeader>
          <DrawerBody>
            <Button type="button">Thao tác trong ngăn kéo</Button>
          </DrawerBody>
          <DrawerFooter>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Đóng nhanh
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
      <Button type="button">Nút ngoài ngăn kéo</Button>
    </div>
  );
}

describe('Drawer primitive', () => {
  it('traps focus, locks body scroll, renders z-50 and 44px close button, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    render(<TestDrawerHarness />);

    const trigger = screen.getByRole('button', { name: 'Mở ngăn kéo' });
    const outsideButton = screen.getByRole('button', { name: 'Nút ngoài ngăn kéo' });
    await user.click(trigger);

    const drawer = screen.getByRole('dialog', { name: 'Chi tiết cơ sở' });
    expect(drawer).toBeInTheDocument();
    expect(drawer.className).toContain('z-50');
    expect(document.body).toHaveAttribute('data-scroll-locked');

    const closeButton = screen.getByRole('button', { name: 'Đóng' });
    expect(closeButton.className).toContain('h-11');
    expect(closeButton.className).toContain('w-11');

    for (let i = 0; i < 4; i += 1) {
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

  it('prevents Escape dismissal while preventClose is active', async () => {
    const user = userEvent.setup();
    render(<TestDrawerHarness preventClose />);

    await user.click(screen.getByRole('button', { name: 'Mở ngăn kéo' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
