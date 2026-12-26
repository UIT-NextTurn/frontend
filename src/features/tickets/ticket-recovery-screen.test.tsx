import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { recordTicketLedgerEntry } from '@/lib/ledger/ticket-ledger';

import { TicketRecoveryScreen } from './ticket-recovery-screen';

describe('TicketRecoveryScreen', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lists same-day device tickets for the active tenant first and hides other tenants', () => {
    recordTicketLedgerEntry({
      ticketCode: 'A-010',
      tenantCode: 'clinic-sai-gon',
      workDate: '2026-12-17',
      serviceName: 'Khám tổng quát',
      customerType: 'WALK_IN',
      recordedAt: '2026-12-17T08:00:00Z',
    });
    recordTicketLedgerEntry({
      ticketCode: 'Z-999',
      tenantCode: 'other-tenant',
      workDate: '2026-12-17',
      serviceName: 'Dịch vụ khác',
      customerType: 'WALK_IN',
      recordedAt: '2026-12-17T08:00:00Z',
    });

    render(
      <TicketRecoveryScreen
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        todayWorkDate="2026-12-17"
      />
    );

    expect(screen.getByRole('link', { name: /Quay lại trang cơ sở/ })).toHaveAttribute(
      'href',
      '/clinic-sai-gon'
    );
    expect(screen.getByText('A-010')).toBeInTheDocument();
    expect(screen.queryByText('Z-999')).not.toBeInTheDocument();
  });

  it('recovers active tickets by 10-digit phone and shows empty state on TICKET_009', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                ticketCode: 'A-042',
                status: 'WAITING',
                serviceName: 'Khám nội',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_009',
            message: 'Hiện chưa có phiếu thứ tự nào đang hoạt động cho số điện thoại này hôm nay.',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <TicketRecoveryScreen
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        todayWorkDate="2026-12-17"
      />
    );

    const input = screen.getByLabelText(/Số điện thoại/);
    fireEvent.change(input, { target: { value: '0901234567' } });
    fireEvent.click(screen.getByRole('button', { name: /Tìm phiếu đang hoạt động/ }));

    await waitFor(() => {
      expect(screen.getByText('A-042')).toBeInTheDocument();
    });

    // Second search triggers TICKET_009 empty state
    fireEvent.change(input, { target: { value: '0911111111' } });
    fireEvent.click(screen.getByRole('button', { name: /Tìm phiếu đang hoạt động/ }));

    await waitFor(() => {
      expect(screen.getByText(/Không tìm thấy phiếu đang hoạt động hôm nay/)).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Đặt lịch hẹn/ })).toHaveAttribute(
      'href',
      '/clinic-sai-gon/book'
    );
  });

  it('announces found-ticket counts, TICKET_009 empty state, HTTP 200 empty arrays, and repeated identical lookups politely', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                ticketCode: 'A-042',
                status: 'WAITING',
                serviceName: 'Khám nội',
              },
              {
                ticketCode: 'B-007',
                status: 'CALLING',
                serviceName: 'Xét nghiệm',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TICKET_009',
            message: 'Hiện chưa có phiếu thứ tự nào đang hoạt động cho số điện thoại này hôm nay.',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <LiveAnnouncerProvider politeQueueDelayMs={0}>
        <TicketRecoveryScreen
          tenantSlug="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          todayWorkDate="2026-12-17"
        />
      </LiveAnnouncerProvider>
    );

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).not.toBeNull();
    expect(politeRegion).toHaveAttribute('role', 'status');
    expect(politeRegion).toHaveAttribute('aria-live', 'polite');

    const input = screen.getByLabelText(/Số điện thoại/);
    const submitButton = screen.getByRole('button', { name: /Tìm phiếu đang hoạt động/ });

    // 1. Found tickets announces ticket count without duplicate live attributes on list
    fireEvent.change(input, { target: { value: '0901234567' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Tìm thấy 2 phiếu đang hoạt động hôm nay.');
    });
    const ticketList = document.querySelector('[data-recovered-ticket-list="true"]');
    expect(ticketList).not.toBeNull();
    expect(ticketList).not.toHaveAttribute('role');
    expect(ticketList).not.toHaveAttribute('aria-live');

    // 2. TICKET_009 / 404 announces empty result without duplicate live attributes on empty box
    fireEvent.change(input, { target: { value: '0911111111' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(politeRegion?.textContent).toBe('Không tìm thấy phiếu đang hoạt động hôm nay.');
    });
    const emptyBox = document.querySelector('[data-recover-empty="true"]');
    expect(emptyBox).not.toBeNull();
    expect(emptyBox).not.toHaveAttribute('role');
    expect(emptyBox).not.toHaveAttribute('aria-live');

    // 3. HTTP 200 empty array re-announces the same empty message (toggling repeat-guard suffix)
    const firstEmptyText = politeRegion?.textContent;
    fireEvent.change(input, { target: { value: '0922222222' } });
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(politeRegion?.textContent).not.toBe(firstEmptyText);
      expect(politeRegion).toHaveTextContent('Không tìm thấy phiếu đang hoạt động hôm nay.');
    });

    // 4. Repeated identical lookup mutates textContent again so VoiceOver re-announces
    const secondEmptyText = politeRegion?.textContent;
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(politeRegion?.textContent).not.toBe(secondEmptyText);
      expect(politeRegion?.textContent).toBe('Không tìm thấy phiếu đang hoạt động hôm nay.');
    });
  });
});
