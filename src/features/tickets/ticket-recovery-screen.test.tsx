import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';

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

  it('pre-fills initialPhone, auto-submits once even under StrictMode, and filters/highlights matching serviceId tickets', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              ticketCode: 'B-202',
              status: 'WAITING',
              serviceId: 'svc-2',
              serviceName: 'Xét nghiệm máu',
            },
            {
              ticketCode: 'A-105',
              status: 'CALLING',
              serviceId: 'svc-1',
              serviceName: 'Khám tổng quát',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    render(
      <StrictMode>
        <TicketRecoveryScreen
          tenantSlug="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          todayWorkDate="2026-12-17"
          initialPhone="0907778888"
          initialServiceId="svc-1"
        />
      </StrictMode>
    );

    expect(screen.getByLabelText(/Số điện thoại/)).toHaveValue('0907778888');

    await waitFor(() => {
      expect(screen.getByText('A-105')).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/public/clinic-sai-gon/tickets/recover?customerPhone=0907778888',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );

    // Default filtered view shows only matching service ticket with highlight badge
    expect(screen.queryByText('B-202')).not.toBeInTheDocument();
    expect(screen.getByText('Dịch vụ đã chọn')).toBeInTheDocument();

    // Clicking toggle shows all recovered tickets with matching service first
    fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả phiếu (2)' }));

    const listItems = document.querySelectorAll('[data-recovered-ticket-list="true"] > li');
    expect(listItems).toHaveLength(2);
    expect(listItems[0]).toHaveTextContent('A-105');
    expect(listItems[0]).toHaveAttribute('data-matching-service', 'true');
    expect(listItems[1]).toHaveTextContent('B-202');
    expect(listItems[1]).toHaveAttribute('data-matching-service', 'false');

    // Toggle back to filtered view
    fireEvent.click(screen.getByRole('button', { name: 'Chỉ xem dịch vụ đã chọn' }));
    expect(screen.queryByText('B-202')).not.toBeInTheDocument();
  });

  it('pre-fills invalid initialPhone without triggering auto-submit on mount', () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    render(
      <TicketRecoveryScreen
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        todayWorkDate="2026-12-17"
        initialPhone="09012"
        initialServiceId="svc-1"
      />
    );

    expect(screen.getByLabelText(/Số điện thoại/)).toHaveValue('09012');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('shows all active tickets with a fallback note when no recovered ticket matches initialServiceId', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              ticketCode: 'B-202',
              status: 'WAITING',
              serviceId: 'svc-2',
              serviceName: 'Xét nghiệm máu',
            },
            {
              ticketCode: 'C-303',
              status: 'WAITING',
              serviceId: 'svc-3',
              serviceName: 'Siêu âm',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    render(
      <TicketRecoveryScreen
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        todayWorkDate="2026-12-17"
        initialPhone="0907778888"
        initialServiceId="svc-missing"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('B-202')).toBeInTheDocument();
      expect(screen.getByText('C-303')).toBeInTheDocument();
    });

    expect(document.querySelector('[data-service-filter-fallback="true"]')).toHaveTextContent(
      'Không tìm thấy phiếu khớp với dịch vụ đã chọn. Đang hiển thị tất cả 2 phiếu đang hoạt động của số điện thoại này.'
    );
    expect(screen.queryByText('Dịch vụ đã chọn')).not.toBeInTheDocument();
  });

  it('clears the active serviceId filter when the user edits the phone input and submits manually', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                ticketCode: 'A-105',
                status: 'WAITING',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
              },
              {
                ticketCode: 'B-202',
                status: 'WAITING',
                serviceId: 'svc-2',
                serviceName: 'Xét nghiệm máu',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                ticketCode: 'A-105',
                status: 'WAITING',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
              },
              {
                ticketCode: 'B-202',
                status: 'WAITING',
                serviceId: 'svc-2',
                serviceName: 'Xét nghiệm máu',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    render(
      <TicketRecoveryScreen
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        todayWorkDate="2026-12-17"
        initialPhone="0907778888"
        initialServiceId="svc-1"
      />
    );

    await waitFor(() => {
      expect(screen.getByText('A-105')).toBeInTheDocument();
    });
    expect(screen.queryByText('B-202')).not.toBeInTheDocument();

    const input = screen.getByLabelText(/Số điện thoại/);
    fireEvent.change(input, { target: { value: '0912345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Tìm phiếu đang hoạt động/ }));

    await waitFor(() => {
      expect(screen.getByText('B-202')).toBeInTheDocument();
    });
    expect(screen.getByText('A-105')).toBeInTheDocument();
    expect(screen.queryByText('Dịch vụ đã chọn')).not.toBeInTheDocument();
    expect(document.querySelector('[data-service-filter-controls="true"]')).toBeNull();
  });
});
