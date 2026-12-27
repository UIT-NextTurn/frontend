import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { AppointmentApiError } from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';

describe('AppointmentPhoneVerificationForm', () => {
  it('validates the phone before calling onSubmit', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();
    render(
      <AppointmentPhoneVerificationForm appointmentCode="APT-20261211-0007" onSubmit={onSubmit} />
    );

    const phoneInput = screen.getByLabelText('Số điện thoại');
    expect(phoneInput).toBeRequired();
    expect(phoneInput).toHaveAttribute('aria-required', 'true');
    await user.type(phoneInput, '123');
    await user.click(screen.getByRole('button', { name: 'Xác minh' }));

    const errorEl = screen.getByText('Số điện thoại phải gồm đúng 10 chữ số.');
    const hintEl = screen.getByText('Nhập số điện thoại đã dùng khi đặt lịch hẹn này.');
    expect(errorEl).toBeInTheDocument();
    expect(phoneInput).toHaveAttribute('aria-invalid', 'true');
    const describedByIds = (phoneInput.getAttribute('aria-describedby') ?? '').split(/\s+/);
    expect(describedByIds).toContain(errorEl.id);
    expect(describedByIds).toContain(hintEl.id);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits the normalized phone alongside the fixed Appointment code', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    render(
      <AppointmentPhoneVerificationForm
        appointmentCode="APT-20261211-0007"
        onSubmit={onSubmit}
        submitLabel="Xác minh để hiện mã"
      />
    );

    expect(screen.getByText('APT-20261211-0007')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh để hiện mã' }));

    expect(onSubmit).toHaveBeenCalledWith('0912345678');
  });

  it('renders generic and field errors from the BFF without raw codes', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn().mockRejectedValue(
      new AppointmentApiError({
        status: 400,
        errorCode: 'SYS_002',
        message: 'Thông tin xác minh không hợp lệ.',
        fieldErrors: { customerPhone: 'Số điện thoại không khớp.' },
      })
    );
    render(
      <AppointmentPhoneVerificationForm appointmentCode="APT-20261211-0007" onSubmit={onSubmit} />
    );

    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xác minh' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Thông tin xác minh không hợp lệ.');
    expect(screen.getByText('Số điện thoại không khớp.')).toBeInTheDocument();
    expect(screen.getByRole('alert').textContent).not.toMatch(/SYS_\d{3}/);
  });

  it('announces client validation errors via LiveAnnouncerProvider and re-announces on repeated invalid submit', async () => {
    const user = userEvent.setup();
    render(
      <LiveAnnouncerProvider>
        <AppointmentPhoneVerificationForm
          appointmentCode="APT-20261211-0007"
          onSubmit={jest.fn()}
        />
      </LiveAnnouncerProvider>
    );

    const assertiveRegion = screen.getByRole('alert');
    expect(assertiveRegion).toHaveAttribute('data-live-announcer', 'assertive');

    const submitButton = screen.getByRole('button', { name: 'Xác minh' });
    await user.click(submitButton);

    await waitFor(() => {
      expect(assertiveRegion.textContent).toBe(
        'Có 1 lỗi cần kiểm tra: Số điện thoại phải gồm đúng 10 chữ số.'
      );
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByText('Số điện thoại phải gồm đúng 10 chữ số.')).not.toHaveAttribute('role');

    const firstAnnouncement = assertiveRegion.textContent;
    await user.click(submitButton);

    await waitFor(() => {
      expect(assertiveRegion.textContent).not.toBe(firstAnnouncement);
    });
    expect(assertiveRegion.textContent).toContain(firstAnnouncement!);
  });
});
