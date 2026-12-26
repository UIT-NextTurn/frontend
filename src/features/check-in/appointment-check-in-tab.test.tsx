import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  AppointmentCheckInTab,
  type AppointmentCheckInTabProps,
} from '@/features/check-in/appointment-check-in-tab';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';

const ISSUED_TICKET: ProjectedPublicTicket = {
  ticketCode: 'B012',
  sequenceNumber: 12,
  workDate: '2026-12-26',
  serviceId: 'svc-1',
  serviceCode: 'KHAM-NOI',
  serviceName: 'Khám nội',
  serviceStandardDuration: 20,
  appointmentCode: 'APT-20261226-0001',
  receptionPointId: 'rp-1',
  receptionPointName: 'Quầy tiếp đón A',
  counterLabel: null,
  recallCount: 0,
  version: 1,
  autoCompleted: false,
  actualDuration: null,
  customerType: 'APPOINTMENT',
  status: 'WAITING',
  currentServingNumber: null,
  queuePosition: 2,
  peopleAheadCount: 1,
  estimatedWaitMinutes: 12,
  approachingTurnAlert: false,
  feedbackToken: null,
  feedbackExpiresAt: null,
  issuedAt: '2026-12-26T08:30:00Z',
  calledAt: null,
  servedAt: null,
  completedAt: null,
};

function renderTab(overrides: Partial<AppointmentCheckInTabProps> = {}) {
  const props: AppointmentCheckInTabProps = {
    tenantSlug: 'phong-kham-a',
    receptionQrToken: 'qr-token-123',
    supportsWalkIn: true,
    appointmentInput: '',
    onAppointmentInputChange: jest.fn(),
    onIssuedTicket: jest.fn(),
    onDynamicQrExpired: jest.fn(),
    onSwitchToWalkIn: jest.fn(),
    ...overrides,
  };

  return {
    ...render(<AppointmentCheckInTab {...props} />),
    props,
  };
}

describe('AppointmentCheckInTab', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('shows validation error when submitting empty appointment input', async () => {
    const user = userEvent.setup();
    renderTab({ appointmentInput: '   ' });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    expect(
      await screen.findByText('Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn của bạn.')
    ).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('submits appointmentId for short codes and qrToken for signed tokens', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: ISSUED_TICKET }),
    });

    const { props } = renderTab({ appointmentInput: '  APT-20261226-0001  ' });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    await waitFor(() => {
      expect(props.onIssuedTicket).toHaveBeenCalledWith(ISSUED_TICKET);
    });
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/public/phong-kham-a/check-in/appointment',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          appointmentId: 'APT-20261226-0001',
          receptionQrToken: 'qr-token-123',
        }),
      })
    );
  });

  it('handles TICKET_012 early check-in with manual retry', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({
          errorCode: 'TICKET_012',
          message: 'Chưa đến giờ tiếp đón.',
          meta: {
            slotStart: '2026-12-26T09:00:00Z',
            earliestCheckInAt: '2026-12-26T08:45:00Z',
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, data: ISSUED_TICKET }),
      });

    const { props } = renderTab({ appointmentInput: 'signed.qr.token' });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    expect(await screen.findByText('Chưa đến giờ tiếp đón')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thử lại/i }));

    await waitFor(() => {
      expect(props.onIssuedTicket).toHaveBeenCalledWith(ISSUED_TICKET);
    });
    expect(global.fetch).toHaveBeenLastCalledWith(
      '/api/public/phong-kham-a/check-in/appointment',
      expect.objectContaining({
        body: JSON.stringify({
          qrToken: 'signed.qr.token',
          receptionQrToken: 'qr-token-123',
        }),
      })
    );
  });

  it('handles TICKET_013 late check-in and switches to walk-in with serviceId', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        errorCode: 'TICKET_013',
        message: 'Đã quá giờ hẹn.',
        meta: { serviceId: 'svc-9' },
      }),
    });

    const { props } = renderTab({ appointmentInput: 'APT-20261226-0002' });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    expect(await screen.findByText('Đã quá khung giờ tiếp đón')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));
    expect(props.onSwitchToWalkIn).toHaveBeenCalledWith('svc-9');
  });

  it('handles CHECKIN_005 expiry and server field validation errors', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ errorCode: 'CHECKIN_005' }),
    });

    const { props } = renderTab({ appointmentInput: 'APT-20261226-0003' });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    await waitFor(() => {
      expect(props.onDynamicQrExpired).toHaveBeenCalledTimes(1);
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        errorCode: 'SYS_002',
        data: { appointmentId: 'Mã lịch hẹn không tồn tại.' },
      }),
    });

    await user.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/i }));

    expect(await screen.findByText('Mã lịch hẹn không tồn tại.')).toBeInTheDocument();
  });
});
