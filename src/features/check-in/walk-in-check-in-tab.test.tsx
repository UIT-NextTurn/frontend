import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { CheckInServiceOption } from '@/features/check-in/check-in.types';
import {
  WalkInCheckInTab,
  type WalkInCheckInTabProps,
} from '@/features/check-in/walk-in-check-in-tab';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';

const SERVICES: CheckInServiceOption[] = [
  {
    id: 'svc-1',
    serviceCode: 'KHAM-TQ',
    serviceName: 'Khám tổng quát',
    standardDuration: 20,
    price: 150000,
  },
  {
    id: 'svc-2',
    serviceCode: 'XN-MAU',
    serviceName: 'Xét nghiệm máu',
    standardDuration: 15,
    price: 100000,
  },
];

const ISSUED_TICKET: ProjectedPublicTicket = {
  ticketCode: 'A001',
  sequenceNumber: 1,
  workDate: '2026-12-26',
  serviceId: 'svc-1',
  serviceCode: 'KHAM-TQ',
  serviceName: 'Khám tổng quát',
  serviceStandardDuration: 20,
  appointmentCode: null,
  receptionPointId: 'rp-1',
  receptionPointName: 'Quầy tiếp đón A',
  counterLabel: null,
  recallCount: 0,
  version: 1,
  autoCompleted: false,
  actualDuration: null,
  customerType: 'WALK_IN',
  status: 'WAITING',
  currentServingNumber: null,
  queuePosition: 1,
  peopleAheadCount: 0,
  estimatedWaitMinutes: 10,
  approachingTurnAlert: false,
  feedbackToken: null,
  feedbackExpiresAt: null,
  issuedAt: '2026-12-26T08:00:00Z',
  calledAt: null,
  servedAt: null,
  completedAt: null,
};

function renderTab(overrides: Partial<WalkInCheckInTabProps> = {}) {
  const props: WalkInCheckInTabProps = {
    tenantSlug: 'phong-kham-a',
    receptionQrToken: 'qr-token-123',
    scopedService: null,
    availableServices: SERVICES,
    selectedServiceId: 'svc-1',
    customerPhone: '',
    customerName: '',
    onSelectServiceId: jest.fn(),
    onCustomerPhoneChange: jest.fn(),
    onCustomerNameChange: jest.fn(),
    onIssuedTicket: jest.fn(),
    onDynamicQrExpired: jest.fn(),
    ...overrides,
  };

  return {
    ...render(<WalkInCheckInTab {...props} />),
    props,
  };
}

describe('WalkInCheckInTab', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('validates missing service and invalid phone before calling fetch, links serviceErrorId, and focuses the first enabled service radio', async () => {
    const user = userEvent.setup();
    renderTab({ selectedServiceId: '', customerPhone: '09123' });

    const serviceGroup = screen.getByRole('radiogroup', { name: 'Chọn dịch vụ' });
    expect(serviceGroup).toHaveAttribute('aria-required', 'true');
    expect(serviceGroup).not.toHaveAttribute('aria-invalid');

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    const serviceErrorEl = await screen.findByText('Vui lòng chọn dịch vụ bạn cần thực hiện.');
    expect(serviceErrorEl).toHaveAttribute('role', 'alert');
    expect(serviceErrorEl.id).toBeTruthy();
    expect(serviceGroup).toHaveAttribute('aria-invalid', 'true');
    expect(serviceGroup).toHaveAttribute('aria-describedby', serviceErrorEl.id);
    expect(screen.getByRole('radio', { name: /Khám tổng quát/i })).toHaveFocus();
    expect(screen.getByText('Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('blocks the 0000000000 placeholder phone number', async () => {
    const user = userEvent.setup();
    renderTab({ selectedServiceId: 'svc-1', customerPhone: '0000000000' });

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    expect(
      await screen.findByText(
        'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
      )
    ).toBeInTheDocument();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('focuses the phone input when user clicks companion phone guidance', async () => {
    const user = userEvent.setup();
    renderTab();

    await user.click(screen.getByRole('button', { name: /Không có số điện thoại\?/i }));
    expect(screen.getByText(/Số điện thoại là bắt buộc/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Dùng số của người đi cùng/i }));
    expect(screen.getByLabelText(/Số điện thoại/i)).toHaveFocus();
  });

  it('submits valid walk-in payload and invokes onIssuedTicket', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: ISSUED_TICKET }),
    });

    const { props } = renderTab({
      selectedServiceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: '  Nguyễn Văn A  ',
    });

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    await waitFor(() => {
      expect(props.onIssuedTicket).toHaveBeenCalledWith(ISSUED_TICKET);
    });

    expect(global.fetch).toHaveBeenCalledWith(
      '/api/public/phong-kham-a/check-in/walk-in',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          serviceId: 'svc-1',
          customerPhone: '0901234567',
          customerName: 'Nguyễn Văn A',
          receptionQrToken: 'qr-token-123',
        }),
      })
    );
  });

  it('looks up and links existing ticket on TICKET_015 duplicate error', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: false,
        json: async () => ({ errorCode: 'TICKET_015', message: 'Duplicate ticket' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, data: [ISSUED_TICKET] }),
      });

    renderTab({ selectedServiceId: 'svc-1', customerPhone: '0901234567' });

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    expect(await screen.findByText('A001')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Mở phiếu/i })).toHaveAttribute(
      'href',
      '/phong-kham-a/tickets/A001'
    );
  });

  it('renders capacity full recovery panel on TICKET_011', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ errorCode: 'TICKET_011' }),
    });

    renderTab({ selectedServiceId: 'svc-1', customerPhone: '0901234567' });

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    expect(await screen.findByText('Hiện chưa thể lấy số trực tiếp')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Đặt lịch hẹn cho ngày khác/i })).toHaveAttribute(
      'href',
      '/phong-kham-a/book'
    );
  });

  it('invokes onDynamicQrExpired on CHECKIN_005 and maps server field errors', async () => {
    const user = userEvent.setup();
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ errorCode: 'CHECKIN_005' }),
    });

    const { props } = renderTab({ selectedServiceId: 'svc-1', customerPhone: '0901234567' });
    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    await waitFor(() => {
      expect(props.onDynamicQrExpired).toHaveBeenCalledTimes(1);
    });

    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      json: async () => ({
        errorCode: 'SYS_002',
        data: { customerPhone: 'Số điện thoại bị chặn bởi hệ thống.' },
      }),
    });

    await user.click(screen.getByRole('button', { name: /Lấy số vãng lai/i }));

    expect(await screen.findByText('Số điện thoại bị chặn bởi hệ thống.')).toBeInTheDocument();
  });
});
