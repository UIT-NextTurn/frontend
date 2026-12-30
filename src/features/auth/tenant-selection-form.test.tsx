import { render, screen } from '@testing-library/react';

import { TenantSelectionForm } from './tenant-selection-form';

describe('TenantSelectionForm transient outage recovery UX', () => {
  it('renders the outage banner and /api/auth/resume retry link when reason=unavailable and canRetryResume is true', () => {
    render(
      <TenantSelectionForm
        initialTenantCode="pk-alpha"
        reason="unavailable"
        nextPath="/pk-alpha/counter/intake"
        canRetryResume
      />
    );

    expect(screen.queryByTestId('session-expired-banner')).not.toBeInTheDocument();
    const banner = screen.getByTestId('session-unavailable-banner');
    expect(banner).toHaveTextContent('Dịch vụ xác thực tạm thời gián đoạn');

    const retryLink = screen.getByRole('link', { name: 'Thử lại / Tiếp tục phiên' });
    expect(retryLink).toHaveAttribute(
      'href',
      '/api/auth/resume?next=%2Fpk-alpha%2Fcounter%2Fintake'
    );
  });

  it('links directly to /api/auth/resume when nextPath is omitted and canRetryResume is true', () => {
    render(<TenantSelectionForm reason="unavailable" canRetryResume />);

    expect(screen.getByRole('link', { name: 'Thử lại / Tiếp tục phiên' })).toHaveAttribute(
      'href',
      '/api/auth/resume'
    );
  });

  it('hides the /api/auth/resume retry link when reason=unavailable and canRetryResume is false', () => {
    render(
      <TenantSelectionForm
        initialTenantCode="pk-alpha"
        reason="unavailable"
        nextPath="/pk-alpha/tenant"
        canRetryResume={false}
      />
    );

    expect(screen.getByTestId('session-unavailable-banner')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Thử lại / Tiếp tục phiên' })
    ).not.toBeInTheDocument();
  });

  it('does not render the /api/auth/resume retry link when reason=expired even if canRetryResume is true', () => {
    render(
      <TenantSelectionForm
        initialTenantCode="pk-alpha"
        reason="expired"
        nextPath="/pk-alpha/tenant"
        canRetryResume
      />
    );

    expect(screen.getByTestId('session-expired-banner')).toBeInTheDocument();
    expect(screen.queryByTestId('session-unavailable-banner')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Thử lại / Tiếp tục phiên' })
    ).not.toBeInTheDocument();
  });
});
