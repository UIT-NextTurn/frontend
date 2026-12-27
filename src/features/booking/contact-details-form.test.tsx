import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { ContactDetailsForm } from './contact-details-form';

describe('ContactDetailsForm', () => {
  it('enforces double-entry phone and explicit attestation on first Appointment without claiming phone is verified', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();

    render(
      <ContactDetailsForm
        verifiedEmail="an@example.vn"
        claimedPhone={undefined}
        selectedServicePointName="Để cơ sở sắp xếp"
        isSubmitting={false}
        onSubmit={onSubmit}
      />
    );

    const emailInput = screen.getByLabelText('Email xác nhận');
    expect(emailInput).toHaveAttribute('readonly');
    expect(emailInput).toHaveValue('an@example.vn');

    expect(document.body.textContent).not.toMatch(/số điện thoại đã xác thực/i);

    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.type(screen.getByLabelText('Số điện thoại liên hệ'), '0901234567');
    await user.type(screen.getByLabelText('Nhập lại số điện thoại'), '0901234568');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    expect(await screen.findByText('Số điện thoại nhập lại chưa khớp.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Nhập lại số điện thoại'));
    await user.type(screen.getByLabelText('Nhập lại số điện thoại'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    expect(
      await screen.findByText('Vui lòng xác nhận số điện thoại liên hệ và tra cứu.')
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('checkbox', {
        name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
      })
    );
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        customerName: 'Nguyễn Văn An',
        customerPhone: '0901234567',
        customerEmail: 'an@example.vn',
        notes: undefined,
      });
    });
  });

  it('pre-fills claimedPhone on returning session and maps SYS_002 field errors', async () => {
    const { rerender } = render(
      <ContactDetailsForm
        verifiedEmail="an@example.vn"
        claimedPhone="0901234567"
        selectedServicePointName="Bác sĩ Lan"
        isSubmitting={false}
        fieldErrors={{ customerEmail: 'Email đặt lịch phải trùng với email đã xác minh.' }}
        onSubmit={jest.fn()}
      />
    );

    expect(screen.getByLabelText('Số điện thoại liên hệ')).toHaveValue('0901234567');
    expect(screen.queryByLabelText('Nhập lại số điện thoại')).not.toBeInTheDocument();
    expect(
      await screen.findByText('Email đặt lịch phải trùng với email đã xác minh.')
    ).toBeInTheDocument();

    rerender(
      <ContactDetailsForm
        verifiedEmail="an@example.vn"
        claimedPhone="0901234567"
        selectedServicePointName="Bác sĩ Lan"
        isSubmitting={false}
        appt017Recovery={{
          message: 'Điểm phục vụ bạn chọn hiện không khả dụng cho khung giờ này.',
          alternativeServicePoints: [
            { id: 'sp-2', staffCode: 'STF-2', fullName: 'Bác sĩ Minh', availableDates: [] },
          ],
          onChooseReplacement: jest.fn(),
          onChoosePooled: jest.fn(),
        }}
        onSubmit={jest.fn()}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Điểm phục vụ bạn chọn hiện không khả dụng'
    );
    expect(screen.getByRole('button', { name: /Bác sĩ Minh/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Để cơ sở sắp xếp' })).toBeInTheDocument();
  });

  it('locks customerPhone as readOnly when claimedPhone is already bound', () => {
    render(
      <ContactDetailsForm
        verifiedEmail="khach@example.vn"
        claimedPhone="0901234567"
        selectedServicePointName="Để cơ sở sắp xếp"
        isSubmitting={false}
        onSubmit={jest.fn()}
      />
    );

    const phoneInput = screen.getByLabelText('Số điện thoại liên hệ');
    expect(phoneInput).toHaveAttribute('readonly');
    expect(phoneInput).toHaveValue('0901234567');
  });

  it('locks asserted phone and keeps customerEmail editable and required for phone-only Widget SSO', async () => {
    const user = userEvent.setup();
    const onSubmit = jest.fn();

    render(
      <ContactDetailsForm
        verifiedEmail=""
        emailLocked={false}
        claimedPhone="0901234567"
        initialCustomerName="Nguyễn Văn Khách"
        selectedServicePointName="Để cơ sở sắp xếp"
        isSubmitting={false}
        onSubmit={onSubmit}
      />
    );

    const phoneInput = screen.getByLabelText('Số điện thoại liên hệ');
    expect(phoneInput).toHaveAttribute('readonly');
    expect(phoneInput).toHaveValue('0901234567');
    expect(screen.queryByLabelText('Nhập lại số điện thoại')).not.toBeInTheDocument();

    const emailInput = screen.getByLabelText('Email xác nhận');
    expect(emailInput).not.toHaveAttribute('readonly');
    expect(emailInput).toHaveValue('');
    expect(screen.queryByText('Đã khóa theo email đã xác minh')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));
    expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(emailInput, 'khach.moi@example.vn');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        customerName: 'Nguyễn Văn Khách',
        customerPhone: '0901234567',
        customerEmail: 'khach.moi@example.vn',
        notes: undefined,
      });
    });
  });

  it('announces client validation summary including phoneAttested checkbox error via LiveAnnouncerProvider while keeping inline errors non-live', async () => {
    const user = userEvent.setup();
    render(
      <LiveAnnouncerProvider>
        <ContactDetailsForm
          verifiedEmail="an@example.vn"
          claimedPhone={undefined}
          selectedServicePointName="Để cơ sở sắp xếp"
          isSubmitting={false}
          onSubmit={jest.fn()}
        />
      </LiveAnnouncerProvider>
    );

    const assertiveRegion = screen.getByRole('alert');
    expect(assertiveRegion).toHaveAttribute('data-live-announcer', 'assertive');

    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.type(screen.getByLabelText('Số điện thoại liên hệ'), '0901234567');
    await user.type(screen.getByLabelText('Nhập lại số điện thoại'), '0901234567');

    // Leave phoneAttested unchecked and submit.
    const submitButton = screen.getByRole('button', { name: 'Xác nhận đặt hẹn' });
    await user.click(submitButton);

    await waitFor(() => {
      expect(assertiveRegion.textContent).toBe(
        'Có 1 lỗi cần kiểm tra: Vui lòng xác nhận số điện thoại liên hệ và tra cứu.'
      );
    });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Có 1 lỗi cần kiểm tra' })).toBeInTheDocument();

    const attestCheckbox = screen.getByRole('checkbox', {
      name: /Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn/i,
    });
    const attestError = screen.getByText('Vui lòng xác nhận số điện thoại liên hệ và tra cứu.');
    expect(attestCheckbox).toHaveAttribute('aria-invalid', 'true');
    expect(attestCheckbox).toHaveAttribute('aria-describedby', attestError.id);
    expect(attestError).not.toHaveAttribute('role');

    // Repeat submit with the same unchecked state re-announces cleanly.
    const firstAnnouncement = assertiveRegion.textContent;
    await user.click(submitButton);
    await waitFor(() => {
      expect(assertiveRegion.textContent).not.toBe(firstAnnouncement);
    });
    expect(assertiveRegion.textContent).toContain(firstAnnouncement!);
  });
});
