import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { ReceptionPointsScreen } from './reception-points-screen';

function renderWithQuery(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('ReceptionPointsScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const samplePoints = [
    {
      id: 'rp-active',
      pointCode: 'LOBBY-01',
      pointName: 'Sảnh chính',
      locationLabel: 'Tầng 1',
      qrMode: 'DYNAMIC',
      rotationSeconds: 60,
      status: 'ACTIVE',
    },
    {
      id: 'rp-inactive',
      pointCode: 'LOBBY-02',
      pointName: 'Quầy phụ',
      locationLabel: 'Tầng 2',
      qrMode: 'STATIC',
      rotationSeconds: null,
      status: 'INACTIVE',
    },
  ];

  it('never fetches GET .../qr for INACTIVE points, exposes zero edit/delete controls, and hides rotationSeconds for STATIC on create', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: samplePoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [],
              page: 1,
              size: 100,
              totalElements: 0,
              totalPages: 0,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: null }), { status: 200 });
    });

    renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /chỉnh sửa/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /xóa/i })).not.toBeInTheDocument();

    const viewActiveQrButton = screen.getByRole('button', { name: 'Xem QR Sảnh chính' });
    const viewInactiveQrButton = screen.getByRole('button', { name: 'Xem QR Quầy phụ' });
    expect(viewInactiveQrButton).toHaveTextContent('Xem QR');
    expect(viewActiveQrButton).toHaveAttribute('aria-pressed', 'false');
    expect(viewInactiveQrButton).toHaveAttribute('aria-pressed', 'false');
    await user.click(viewInactiveQrButton);
    expect(viewInactiveQrButton).toHaveAttribute('aria-pressed', 'true');
    expect(viewActiveQrButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Điểm tiếp đón đang đóng')).toBeInTheDocument();

    const qrCalls = fetchSpy.mock.calls.filter(([url]) => String(url).includes('/qr'));
    expect(qrCalls).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: /Tạo điểm tiếp đón/i }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Chu kỳ xoay vòng (giây)')).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Chế độ mã QR'), 'STATIC');
    expect(within(dialog).queryByLabelText('Chu kỳ xoay vòng (giây)')).not.toBeInTheDocument();
  });

  it('opens exact ISS-008 alertdialog modals for rotate and deactivate actions', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: samplePoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/reception-points/rp-active/qr') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              receptionPointId: 'rp-active',
              pointCode: 'LOBBY-01',
              pointName: 'Sảnh chính',
              qrMode: 'DYNAMIC',
              qrToken: 'tok-1',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-1',
              rotationSeconds: 60,
              remainingSeconds: 40,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đóng điểm tiếp đón Sảnh chính' }));
    const deactivateModal = screen.getByRole('alertdialog');
    expect(deactivateModal).toHaveTextContent('Xác nhận đóng điểm tiếp đón');
    expect(deactivateModal).toHaveTextContent(
      'Khách hàng sẽ không thể tiếp tục quét mã tại điểm này cho đến khi mở lại'
    );
    await user.click(within(deactivateModal).getByRole('button', { name: 'Hủy' }));

    await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh chính' }));
    expect(
      await screen.findByText('https://booking.nextturn.vn/pk-alpha/check-in?token=tok-1')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Làm mới mã QR/i }));
    const rotateModal = screen.getByRole('alertdialog');
    expect(rotateModal).toHaveTextContent('Xác nhận làm mới mã QR');
    expect(rotateModal).toHaveTextContent(
      'Nền tảng sẽ tạo mới và vô hiệu hóa mã QR đang hiển thị ngay lập tức.'
    );
  });

  it('renders a scannable SVG QR code, ticks countdown down, and auto-refetches before expiry', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    let qrFetchCount = 0;

    try {
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url === '/api/tenant/reception-points') {
          return new Response(JSON.stringify({ success: true, data: samplePoints }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === '/api/tenant/reception-points/rp-active/qr') {
          qrFetchCount += 1;
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                receptionPointId: 'rp-active',
                pointCode: 'LOBBY-01',
                pointName: 'Sảnh chính',
                qrMode: 'DYNAMIC',
                qrToken: `tok-${qrFetchCount}`,
                checkInUrl: `https://booking.nextturn.vn/pk-alpha/check-in?token=tok-${qrFetchCount}`,
                rotationSeconds: 15,
                remainingSeconds: 5,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      });

      renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);
      expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh chính' }));

      const qrSvg = await screen.findByRole('img', { name: 'Mã QR check-in Sảnh chính' });
      expect(qrSvg.tagName.toLowerCase()).toBe('svg');
      expect(await screen.findByText('Làm mới sau 5s')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByText('Làm mới sau 4s')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByText('Làm mới sau 3s')).toBeInTheDocument();

      // Refresh timer fires at (remainingSeconds - 2) * 1000 = 3000ms.
      act(() => {
        jest.advanceTimersByTime(1500);
      });

      await waitFor(() => {
        expect(qrFetchCount).toBeGreaterThanOrEqual(2);
      });
      expect(
        await screen.findByText('https://booking.nextturn.vn/pk-alpha/check-in?token=tok-2')
      ).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('continues rescheduling dynamic QR refresh when backend returns the same token and remainingSeconds', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    let qrFetchCount = 0;

    try {
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url === '/api/tenant/reception-points') {
          return new Response(JSON.stringify({ success: true, data: samplePoints }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url === '/api/tenant/reception-points/rp-active/qr') {
          qrFetchCount += 1;
          const token = qrFetchCount < 3 ? 'tok-same' : 'tok-rotated';
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                receptionPointId: 'rp-active',
                pointCode: 'LOBBY-01',
                pointName: 'Sảnh chính',
                qrMode: 'DYNAMIC',
                qrToken: token,
                checkInUrl: `https://booking.nextturn.vn/pk-alpha/check-in?token=${token}`,
                rotationSeconds: 15,
                remainingSeconds: 1,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      });

      renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);
      expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh chính' }));
      expect(
        await screen.findByText('https://booking.nextturn.vn/pk-alpha/check-in?token=tok-same')
      ).toBeInTheDocument();

      // First refetch returns the exact same token and remainingSeconds=1.
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await waitFor(() => {
        expect(qrFetchCount).toBe(2);
      });

      // Effect must still reschedule because dataUpdatedAt changed.
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await waitFor(() => {
        expect(qrFetchCount).toBeGreaterThanOrEqual(3);
      });
      expect(
        await screen.findByText('https://booking.nextturn.vn/pk-alpha/check-in?token=tok-rotated')
      ).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('displays a top-level destructive alert when reopening an INACTIVE reception point fails', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: samplePoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/reception-points/rp-inactive/status' && init?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'CHECKIN_002',
            message: 'Không thể mở lại điểm tiếp đón đã đóng.',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Quầy phụ')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mở lại điểm tiếp đón Quầy phụ' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể mở lại điểm tiếp đón đã đóng.'
    );
  });

  it('renders an inline create CTA when no reception points exist and opens the create drawer', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [],
              page: 1,
              size: 100,
              totalElements: 0,
              totalPages: 0,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: null }), { status: 200 });
    });

    renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Chưa có điểm tiếp đón nào được tạo.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Tạo điểm tiếp đón đầu tiên/i }));

    expect(
      await screen.findByRole('dialog', { name: 'Tạo điểm tiếp đón mới' })
    ).toBeInTheDocument();
  });

  it('announces clipboard copy confirmation politely while keeping focus on the copy button', async () => {
    const user = userEvent.setup();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: samplePoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/reception-points/rp-active/qr') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              receptionPointId: 'rp-active',
              pointCode: 'LOBBY-01',
              pointName: 'Sảnh chính',
              qrMode: 'DYNAMIC',
              qrToken: 'tok-copy',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-copy',
              rotationSeconds: 60,
              remainingSeconds: 40,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithQuery(
      <LiveAnnouncerProvider politeQueueDelayMs={0}>
        <ReceptionPointsScreen tenantSlug="pk-alpha" />
      </LiveAnnouncerProvider>
    );
    expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh chính' }));
    const copyButton = await screen.findByRole('button', { name: 'Sao chép đường dẫn' });
    await user.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-copy'
      );
    });
    expect(copyButton).toHaveFocus();
    expect(copyButton).toHaveTextContent('Đã sao chép');
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Đã sao chép đường dẫn check-in vào bảng nhớ tạm.'
    );
  });
});
