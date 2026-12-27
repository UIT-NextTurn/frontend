import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantQueryErrorAlert } from '@/features/tenant-admin/components/tenant-query-error-alert';
import { TenantAdminApiError } from '@/features/tenant-admin/tenant-admin-api';

describe('TenantQueryErrorAlert', () => {
  it('displays TenantAdminApiError message and invokes onRetry when clicking Thử lại', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();

    render(
      <TenantQueryErrorAlert
        error={new TenantAdminApiError('Máy chủ tạm thời không phản hồi.', 503)}
        fallbackMessage="Không thể tải dữ liệu. Vui lòng thử lại."
        onRetry={onRetry}
      />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Máy chủ tạm thời không phản hồi.');

    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton).toBeEnabled();
    await user.click(retryButton);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('falls back to fallbackMessage for non-API errors and blank API error messages', () => {
    const { rerender } = render(
      <TenantQueryErrorAlert
        error={new TypeError('Failed to fetch')}
        fallbackMessage="Không thể tải danh sách. Vui lòng thử lại."
        onRetry={jest.fn()}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể tải danh sách. Vui lòng thử lại.'
    );

    rerender(
      <TenantQueryErrorAlert
        error={new TenantAdminApiError('   ', 500)}
        fallbackMessage="Không thể tải danh sách. Vui lòng thử lại."
        onRetry={jest.fn()}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể tải danh sách. Vui lòng thử lại.'
    );
  });

  it('shows pending retry label and disables button when isRetrying is true', () => {
    render(
      <TenantQueryErrorAlert
        error={new Error('Network error')}
        fallbackMessage="Không thể tải dữ liệu."
        onRetry={jest.fn()}
        isRetrying
      />
    );

    const retryButton = screen.getByRole('button', { name: 'Đang thử lại…' });
    expect(retryButton).toBeDisabled();
  });
});
