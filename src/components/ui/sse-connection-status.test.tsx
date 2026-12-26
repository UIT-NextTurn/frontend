import { fireEvent, render, screen } from '@testing-library/react';

import { SseConnectionStatus } from './sse-connection-status';

describe('SseConnectionStatus', () => {
  it('renders only the syncing badge while the stream is live or reconnecting', () => {
    const { rerender } = render(
      <SseConnectionStatus state="live" label="syncing" onRefresh={jest.fn()} />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Đang đồng bộ');
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();

    rerender(<SseConnectionStatus state="reconnecting" label="syncing" onRefresh={jest.fn()} />);

    expect(screen.getByRole('status')).toHaveTextContent('Đang đồng bộ');
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  });

  it('renders Mất kết nối with Làm mới only after settling to lost', () => {
    const onRefresh = jest.fn();
    const { rerender } = render(
      <SseConnectionStatus state="reconnecting" label="disconnected" onRefresh={onRefresh} />
    );

    expect(screen.getByRole('status')).toHaveTextContent('Mất kết nối');
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();

    rerender(<SseConnectionStatus state="lost" label="disconnected" onRefresh={onRefresh} />);

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the terminal state free of a manual refresh action', () => {
    render(<SseConnectionStatus state="terminal" label="syncing" onRefresh={jest.fn()} />);

    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  });
});
