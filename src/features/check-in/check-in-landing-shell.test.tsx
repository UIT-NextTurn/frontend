import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { saveCheckInDraft } from '@/features/check-in/check-in-draft';

import { CheckInLandingShell } from './check-in-landing-shell';

const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

function makeResolvePayload() {
  return {
    success: true,
    data: {
      tenantCode: 'clinic-sai-gon',
      tenantName: 'Phòng khám Sài Gòn',
      receptionPointId: 'rp-1',
      pointCode: 'RP-01',
      pointName: 'Quầy tiếp đón sảnh chính',
      locationLabel: 'Tầng 1 - Sảnh A',
      qrMode: 'DYNAMIC',
      scopedService: null,
      availableServices: [
        {
          id: 'svc-1',
          serviceCode: 'SVC-01',
          serviceName: 'Khám nội',
          standardDuration: 15,
          price: 150000,
        },
      ],
      supportsAppointmentCheckIn: true,
      supportsWalkIn: true,
    },
  };
}

describe('CheckInLandingShell', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    pushMock.mockReset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('blocks issuance with guidance when ?token= is missing', () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken=""
      />
    );

    expect(screen.getByText('Quét mã QR tại điểm tiếp đón')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Quét mã QR tại điểm tiếp đón' })
    ).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renders CHECKIN_005 expired QR recovery, CHECKIN_003 inactive point, and CHECKIN_004 invalid QR', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'CHECKIN_005' }), { status: 400 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'CHECKIN_003' }), { status: 400 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'CHECKIN_004' }), { status: 400 })
      );

    const { unmount } = render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="expired-tok"
      />
    );
    await waitFor(() => {
      expect(screen.getByText('Mã QR đã hết hạn')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument();
    unmount();

    const inactiveRender = render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="inactive-tok"
      />
    );
    await waitFor(() => {
      expect(screen.getByText('Điểm tiếp đón đang tạm ngưng')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    inactiveRender.unmount();

    render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="invalid-tok"
      />
    );
    await waitFor(() => {
      expect(screen.getByText('Mã QR không hợp lệ')).toBeInTheDocument();
    });
  });

  it('restores saved sessionStorage draft on fresh scan and handles TICKET_015 duplicate recovery', async () => {
    saveCheckInDraft('rp-1', {
      activeTab: 'walkin',
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
      appointmentInput: '',
    });

    jest
      .spyOn(global, 'fetch')
      // 1. Resolve
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeResolvePayload()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      // 2. Walk-in submit -> TICKET_015
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_015',
            message: 'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động.',
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        )
      )
      // 3. Recovery lookup -> existing ticket W-019
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [{ ticketCode: 'W-019', serviceId: 'svc-1', status: 'WAITING' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="fresh-tok"
      />
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('0901234567')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Mở phiếu' })).toHaveAttribute(
        'href',
        '/clinic-sai-gon/tickets/W-019'
      );
    });
  });

  it('falls back to Counter Staff guidance on TICKET_015 when recovered tickets belong to another service', async () => {
    saveCheckInDraft('rp-1', {
      activeTab: 'walkin',
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
      appointmentInput: '',
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeResolvePayload()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_015',
            message: 'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động.',
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [{ ticketCode: 'B-999', serviceId: 'svc-other', status: 'WAITING' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="fresh-tok"
      />
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('0901234567')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await waitFor(() => {
      expect(
        screen.getByText(/Vui lòng nhờ nhân viên quầy kiểm tra lại phiếu đang hoạt động của bạn/)
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Mở phiếu' })).not.toBeInTheDocument();
  });

  it('handles TICKET_012 early retry, TICKET_013 switch to walk-in, phone-less block, and TICKET_011 capacity full', async () => {
    jest
      .spyOn(global, 'fetch')
      // 1. Resolve
      .mockResolvedValueOnce(
        new Response(JSON.stringify(makeResolvePayload()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      )
      // 2. Appointment -> TICKET_012
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_012',
            message: 'Chưa đến thời điểm check-in.',
            meta: {
              slotStart: '2026-12-17T09:00:00',
              earliestCheckInAt: '2026-12-17T08:45:00',
            },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      )
      // 3. Manual retry -> TICKET_013
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_013',
            message: 'Lịch hẹn đã quá giờ.',
            meta: { serviceId: 'svc-1' },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      )
      // 4. Walk-in -> TICKET_011
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_011',
            message: 'Hiện chưa thể lấy số trực tiếp.',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <CheckInLandingShell
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialToken="tok-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Mã lịch hẹn/)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Mã lịch hẹn/), {
      target: { value: 'APT-20261217-0001' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tiếp đón lịch hẹn/ }));

    // TICKET_012 early state
    await waitFor(() => {
      expect(screen.getByText('Chưa đến giờ tiếp đón')).toBeInTheDocument();
    });

    // Manual retry -> TICKET_013 late state
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.getByText('Đã quá khung giờ tiếp đón')).toBeInTheDocument();
    });

    // Switch to walk-in with service preselected
    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    // Phone-less guidance & placeholder block
    fireEvent.click(screen.getByRole('button', { name: /Không có số điện thoại/ }));
    expect(screen.getByText('Dùng số của người đi cùng')).toBeInTheDocument();
    expect(screen.getByText('Nhờ nhân viên quầy hỗ trợ')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Số điện thoại/), {
      target: { value: '0000000000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(screen.getByText(/không dùng số giữ chỗ/i)).toBeInTheDocument();

    // Valid phone -> TICKET_011 capacity full
    fireEvent.change(screen.getByLabelText(/Số điện thoại/), {
      target: { value: '0901234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await waitFor(() => {
      expect(screen.getByText('Hiện chưa thể lấy số trực tiếp')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Đặt lịch hẹn cho ngày khác/ })).toHaveAttribute(
      'href',
      '/clinic-sai-gon/book'
    );
  });
});
