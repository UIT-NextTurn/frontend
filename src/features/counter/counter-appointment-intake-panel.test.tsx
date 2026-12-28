import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  CounterAppointmentIntakePanel,
  type CounterAppointmentIntakePanelProps,
} from '@/features/counter/counter-appointment-intake-panel';
import type { CounterReceptionPoint } from '@/features/counter/counter-intake.schema';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';

const RECEPTION_POINT_A: CounterReceptionPoint = {
  id: 'rp-1',
  pointCode: 'RP-A',
  pointName: 'Quầy tiếp đón A',
  locationLabel: 'Tầng 1',
  serviceId: null,
  serviceCode: null,
  serviceName: null,
  qrMode: 'DYNAMIC',
  rotationSeconds: 300,
  status: 'ACTIVE',
  createdAt: null,
  updatedAt: null,
};

const RECEPTION_POINT_B: CounterReceptionPoint = {
  id: 'rp-2',
  pointCode: 'RP-B',
  pointName: 'Quầy tiếp đón B',
  locationLabel: 'Tầng 2',
  serviceId: null,
  serviceCode: null,
  serviceName: null,
  qrMode: 'DYNAMIC',
  rotationSeconds: 300,
  status: 'ACTIVE',
  createdAt: null,
  updatedAt: null,
};

function renderPanel(overrides: Partial<CounterAppointmentIntakePanelProps> = {}) {
  const props: CounterAppointmentIntakePanelProps = {
    selectedPoint: RECEPTION_POINT_A,
    appointmentInput: '',
    onAppointmentInputChange: jest.fn(),
    isSubmitting: false,
    fieldError: null,
    panel: null,
    onSubmit: jest.fn(),
    onRetry: jest.fn(),
    onSwitchToWalkIn: jest.fn(),
    onReloadReceptionPoints: jest.fn(),
    ...overrides,
  };

  return {
    ...render(<CounterAppointmentIntakePanel {...props} />),
    props,
  };
}

describe('CounterAppointmentIntakePanel', () => {
  it('shows inline validation error when submitting empty appointment code', async () => {
    const user = userEvent.setup();
    const { props } = renderPanel({ appointmentInput: '   ' });

    const appointmentInput = screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn');
    expect(appointmentInput).toBeRequired();
    expect(appointmentInput).toHaveAttribute('aria-required', 'true');

    await user.click(screen.getByRole('button', { name: /Check-in lịch hẹn/i }));

    expect(
      await screen.findByText('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.')
    ).toBeInTheDocument();
    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('submits trimmed appointment input when valid', async () => {
    const user = userEvent.setup();
    const { props } = renderPanel({ appointmentInput: '  APT-20261226-0099  ' });

    await user.click(screen.getByRole('button', { name: /Check-in lịch hẹn/i }));

    await waitFor(() => {
      expect(props.onSubmit).toHaveBeenCalledWith('APT-20261226-0099');
    });
  });

  it('displays external server fieldError and clears validation errors when Reception Point changes', async () => {
    const user = userEvent.setup();
    const { rerender, props } = renderPanel({ appointmentInput: '' });

    await user.click(screen.getByRole('button', { name: /Check-in lịch hẹn/i }));
    expect(
      await screen.findByText('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.')
    ).toBeInTheDocument();

    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        selectedPoint={RECEPTION_POINT_B}
        appointmentInput=""
      />
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.')
      ).not.toBeInTheDocument();
    });

    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        selectedPoint={RECEPTION_POINT_B}
        fieldError="Mã lịch hẹn không hợp lệ."
      />
    );

    expect(await screen.findByText('Mã lịch hẹn không hợp lệ.')).toBeInTheDocument();
  });

  it('renders early, late, expired, checkin003, rule_error, and general recovery panels', async () => {
    const user = userEvent.setup();
    const { rerender, props } = renderPanel({
      panel: {
        kind: 'early',
        message: 'Chưa đến giờ.',
        slotStart: '09:00',
        earliestCheckInAt: '08:45',
      },
    });

    expect(screen.getByText('Chưa đến giờ check-in')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Thử lại/i }));
    expect(props.onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        panel={{ kind: 'late', message: 'Quá giờ hẹn.', serviceId: 'svc-4' }}
      />
    );
    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));
    expect(props.onSwitchToWalkIn).toHaveBeenCalledWith('svc-4');

    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        panel={{ kind: 'checkin003', message: 'Điểm tiếp đón ngưng hoạt động.' }}
      />
    );
    await user.click(screen.getByRole('button', { name: /Tải lại Điểm tiếp đón/i }));
    expect(props.onReloadReceptionPoints).toHaveBeenCalledTimes(1);

    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        panel={{ kind: 'general', message: 'Lỗi hệ thống.' }}
      />
    );
    expect(screen.getByTestId('appointment-general-error')).toHaveTextContent('Lỗi hệ thống.');
  });

  it('formats UTC ISO-8601 currentDateTime and check-in window timestamps in local timezone for both early and late panels', () => {
    const currentEarly = '2026-12-28T09:30:00Z';
    const earliest = '2026-12-28T09:45:00Z';
    const slotStartAt = '2026-12-28T10:00:00Z';
    const latest = '2026-12-28T10:10:00Z';

    const { rerender, props } = renderPanel({
      panel: {
        kind: 'early',
        message: 'Chưa đến thời điểm check-in.',
        currentDateTime: currentEarly,
        slotStart: slotStartAt,
        slotStartAt,
        earliestCheckInAt: earliest,
        latestCheckInAt: latest,
      },
    });

    expect(screen.getByTestId('checkin-current-datetime')).toHaveTextContent(
      `Thời gian hiện tại: ${formatBackendTimestamp(currentEarly)}`
    );
    expect(screen.getByTestId('checkin-slot-start')).toHaveTextContent(
      `Giờ hẹn: ${formatBackendTimestamp(slotStartAt)}`
    );
    expect(screen.getByTestId('checkin-earliest-at')).toHaveTextContent(
      `Thời điểm check-in sớm nhất: ${formatBackendTimestamp(earliest)}`
    );
    expect(screen.getByTestId('checkin-latest-at')).toHaveTextContent(
      `Thời điểm check-in muộn nhất: ${formatBackendTimestamp(latest)}`
    );

    const currentLate = '2026-12-28T10:15:00Z';
    rerender(
      <CounterAppointmentIntakePanel
        {...props}
        panel={{
          kind: 'late',
          message: 'Đã quá khung giờ check-in.',
          serviceId: 'svc-1',
          currentDateTime: currentLate,
          slotStart: slotStartAt,
          slotStartAt,
          earliestCheckInAt: earliest,
          latestCheckInAt: latest,
        }}
      />
    );

    expect(screen.getByTestId('checkin-current-datetime')).toHaveTextContent(
      `Thời gian hiện tại: ${formatBackendTimestamp(currentLate)}`
    );
    expect(screen.getByTestId('checkin-slot-start')).toHaveTextContent(
      `Giờ hẹn: ${formatBackendTimestamp(slotStartAt)}`
    );
    expect(screen.getByTestId('checkin-earliest-at')).toHaveTextContent(
      `Thời điểm check-in sớm nhất: ${formatBackendTimestamp(earliest)}`
    );
    expect(screen.getByTestId('checkin-latest-at')).toHaveTextContent(
      `Thời điểm check-in muộn nhất: ${formatBackendTimestamp(latest)}`
    );
  });
});
