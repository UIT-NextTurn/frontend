import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import { Button } from './button';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { PortalContainerProvider } from './portal-container-context';

function ScopedPopoverHarness() {
  const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);

  return (
    <div ref={setPortalHost} data-testid="scoped-portal-host">
      <PortalContainerProvider container={portalHost}>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button">Mở bảng chọn</Button>
          </PopoverTrigger>
          <PopoverContent data-testid="scoped-popover-content">
            Nội dung theo vùng chủ đề
          </PopoverContent>
        </Popover>
      </PortalContainerProvider>
    </div>
  );
}

describe('Popover primitive', () => {
  it('renders content in a document.body portal by default with shared design tokens', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <div data-testid="trigger-wrapper">
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button">Mở thông tin</Button>
          </PopoverTrigger>
          <PopoverContent data-testid="popover-content">Chi tiết nhanh</PopoverContent>
        </Popover>
      </div>
    );

    const trigger = screen.getByRole('button', { name: 'Mở thông tin' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('popover-content')).not.toBeInTheDocument();

    await user.click(trigger);

    const content = screen.getByTestId('popover-content');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(content).toHaveTextContent('Chi tiết nhanh');
    expect(container).not.toContainElement(content);
    expect(document.body).toContainElement(content);
    expect(content.className).toContain('rounded-nt-pane');
    expect(content.className).toContain('border');
    expect(content.className).toContain('bg-nt-surface');
    expect(content.className).toContain('text-nt-ink');
    expect(content.className).toContain('shadow-nt-popover');
  });

  it('mounts into PortalContainerProvider when scoped and supports explicit container override', async () => {
    const user = userEvent.setup();
    render(<ScopedPopoverHarness />);

    await user.click(screen.getByRole('button', { name: 'Mở bảng chọn' }));

    const scopedHost = screen.getByTestId('scoped-portal-host');
    const scopedContent = screen.getByTestId('scoped-popover-content');
    expect(scopedHost).toContainElement(scopedContent);

    const explicitHost = document.createElement('div');
    document.body.appendChild(explicitHost);
    try {
      render(
        <PortalContainerProvider container={scopedHost}>
          <Popover defaultOpen>
            <PopoverTrigger asChild>
              <Button type="button">Nút ghi đè</Button>
            </PopoverTrigger>
            <PopoverContent container={explicitHost} data-testid="explicit-popover-content">
              Nội dung ghi đè
            </PopoverContent>
          </Popover>
        </PortalContainerProvider>
      );

      expect(explicitHost).toContainElement(screen.getByTestId('explicit-popover-content'));
    } finally {
      document.body.removeChild(explicitHost);
    }
  });

  it('dismisses on Escape while restoring focus to the trigger and dismisses on outside click', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button">Mở tùy chọn</Button>
          </PopoverTrigger>
          <PopoverContent data-testid="dismissible-popover">
            <Button type="button">Tác vụ bên trong</Button>
          </PopoverContent>
        </Popover>
        <Button type="button">Nút bên ngoài</Button>
      </div>
    );

    const trigger = screen.getByRole('button', { name: 'Mở tùy chọn' });
    await user.click(trigger);
    expect(screen.getByTestId('dismissible-popover')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByTestId('dismissible-popover')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    expect(screen.getByTestId('dismissible-popover')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Nút bên ngoài' }));
    await waitFor(() => {
      expect(screen.queryByTestId('dismissible-popover')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
  });
});
