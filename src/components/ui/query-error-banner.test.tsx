import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { QueryErrorBanner } from './query-error-banner';

describe('QueryErrorBanner', () => {
  it('renders a destructive alert with role="alert", message, and data-testid', () => {
    render(
      <QueryErrorBanner
        message="Không thể tải dữ liệu. Vui lòng thử lại."
        data-testid="sample-error-banner"
      />
    );

    const alert = screen.getByTestId('sample-error-banner');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent('Không thể tải dữ liệu. Vui lòng thử lại.');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('calls onRetry when the inline retry button is clicked', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();

    render(<QueryErrorBanner message="Lỗi tải dữ liệu." onRetry={onRetry} />);

    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('disables the retry button and shows retrying copy while isRetrying is true', () => {
    render(
      <QueryErrorBanner
        message="Lỗi tải dữ liệu."
        onRetry={jest.fn()}
        isRetrying
        retryLabel="Tải lại"
      />
    );

    const retryButton = screen.getByRole('button', { name: 'Đang thử lại…' });
    expect(retryButton).toBeDisabled();
    expect(retryButton).toHaveAttribute('aria-busy', 'true');
  });

  it('supports custom retryLabel and dismiss action', async () => {
    const user = userEvent.setup();
    const onDismiss = jest.fn();

    render(
      <QueryErrorBanner
        message="Không thể phê duyệt cơ sở."
        onRetry={jest.fn()}
        retryLabel="Kiểm tra lại"
        onDismiss={onDismiss}
      />
    );

    expect(screen.getByRole('button', { name: 'Kiểm tra lại' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Đóng' }));

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
