import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ConnectionStatusBadge, connectionStatusLabels } from './connection-status-badge';

describe('ConnectionStatusBadge', () => {
  it('defines only the two canonical labels from ADR-0002', () => {
    expect(connectionStatusLabels).toEqual({
      syncing: 'Đang đồng bộ',
      disconnected: 'Mất kết nối',
    });
  });

  it('renders Đang đồng bộ for the syncing label', () => {
    render(<ConnectionStatusBadge label="syncing" />);

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Đang đồng bộ');
    expect(status).toHaveAttribute('data-connection-status', 'syncing');
  });

  it('renders Mất kết nối for the disconnected label', () => {
    render(<ConnectionStatusBadge label="disconnected" />);

    expect(screen.getByRole('status')).toHaveTextContent('Mất kết nối');
    expect(screen.getByRole('status')).toHaveAttribute('data-connection-status', 'disconnected');
  });

  it('renders no manual refresh action by default so the Lobby never shows Làm mới', () => {
    render(<ConnectionStatusBadge label="disconnected" />);

    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  });

  it('exposes an optional manual refresh action for attended surfaces', async () => {
    const user = userEvent.setup();
    const onRefresh = jest.fn();
    render(<ConnectionStatusBadge label="disconnected" onRefresh={onRefresh} />);

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('announces status changes politely and applies contrast-safe semantic tone and focus tokens', () => {
    const onRefresh = jest.fn();
    const { rerender } = render(<ConnectionStatusBadge label="syncing" onRefresh={onRefresh} />);

    const syncing = screen.getByRole('status');
    expect(syncing).toHaveAttribute('aria-live', 'polite');
    expect(syncing.className).toContain('border-nt-brand-border');
    expect(syncing.className).toContain('bg-nt-brand-wash');
    expect(syncing.className).toContain('text-nt-brand-ink');
    expect(syncing.className).not.toMatch(/\btext-nt-brand\b(?!-)/);

    const dot = syncing.querySelector('span[aria-hidden="true"]');
    expect(dot?.className).toContain('bg-nt-brand-ink');

    const refreshButton = screen.getByRole('button', { name: 'Làm mới' });
    expect(refreshButton.className).toContain('focus-visible:outline-2');
    expect(refreshButton.className).toContain('focus-visible:outline-offset-2');
    expect(refreshButton.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(refreshButton.className).not.toContain('focus-visible:outline-nt-brand');

    rerender(<ConnectionStatusBadge label="disconnected" onRefresh={onRefresh} />);

    const disconnected = screen.getByRole('status');
    expect(disconnected.className).toContain('bg-nt-crimson-wash');
    expect(disconnected.className).toContain('text-nt-crimson-ink');
    expect(disconnected.className).not.toContain('bg-nt-brand-wash');
  });
});
