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

  it('renders QueryErrorBanner with inline retry for pointsQuery and qrQuery failures', async () => {
    const user = userEvent.setup();
    let pointsAttempts = 0;
    let qrAttempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        pointsAttempts += 1;
        if (pointsAttempts === 1) {
          return new Response(
            JSON.stringify({ success: false, message: 'Lỗi tải điểm tiếp đón.' }),
            { status: 500, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true, data: samplePoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/reception-points/rp-active/qr') {
        qrAttempts += 1;
        if (qrAttempts === 1) {
          return new Response(JSON.stringify({ success: false, message: 'Lỗi tải mã QR.' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              receptionPointId: 'rp-active',
              pointCode: 'LOBBY-01',
              pointName: 'Sảnh chính',
              qrMode: 'DYNAMIC',
              qrToken: 'tok-ok',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-ok',
              rotationSeconds: 60,
              remainingSeconds: 40,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { items: [], page: 1, size: 100, totalElements: 0, totalPages: 0 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Lỗi tải điểm tiếp đón.');
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Sảnh chính')).toBeInTheDocument();
    expect(pointsAttempts).toBe(2);

    await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh chính' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Lỗi tải mã QR.');
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('button', { name: 'Sao chép đường dẫn' })).toBeInTheDocument();
    expect(qrAttempts).toBe(2);
  });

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
    const lobbyDisplayLink = screen.getByRole('link', { name: 'Mở màn hình sảnh' });
    expect(lobbyDisplayLink).toHaveAttribute('href', '/pk-alpha/display');
    expect(lobbyDisplayLink).toHaveAttribute('target', '_blank');
    expect(lobbyDisplayLink).toHaveAttribute('rel', 'noopener noreferrer');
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

  it('renders dedicated print poster with concrete hex QR colors, A4/A5 toggle, print, and SVG/PNG downloads for STATIC active points', async () => {
    const user = userEvent.setup();
    const staticPoints = [
      {
        id: 'rp-static-full',
        pointCode: 'LOBBY-01',
        pointName: 'Sảnh tiếp đón tầng 1',
        locationLabel: 'Tầng 1 · Khu A',
        serviceName: 'Khám tổng quát',
        qrMode: 'STATIC',
        rotationSeconds: null,
        status: 'ACTIVE',
      },
      {
        id: 'rp-static-minimal',
        pointCode: 'LOBBY-03',
        pointName: 'Quầy phụ',
        locationLabel: null,
        serviceName: null,
        qrMode: 'STATIC',
        rotationSeconds: null,
        status: 'ACTIVE',
      },
    ];

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/reception-points') {
        return new Response(JSON.stringify({ success: true, data: staticPoints }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/reception-points/rp-static-full/qr') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              receptionPointId: 'rp-static-full',
              pointCode: 'LOBBY-01',
              pointName: 'Sảnh tiếp đón tầng 1',
              locationLabel: 'Tầng 1 · Khu A',
              tenantCode: 'PK-ALPHA',
              serviceName: 'Khám tổng quát',
              qrMode: 'STATIC',
              qrToken: 'tok-static-1',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-static-1',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/reception-points/rp-static-minimal/qr') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              receptionPointId: 'rp-static-minimal',
              pointCode: 'LOBBY-03',
              pointName: 'Quầy phụ',
              locationLabel: null,
              tenantCode: null,
              serviceName: null,
              qrMode: 'STATIC',
              qrToken: 'tok-static-3',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-static-3',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const printSpy = jest.spyOn(window, 'print').mockImplementation(() => undefined);
    const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjectUrlSpy = jest.fn().mockReturnValue('blob:nextturn-poster');
    const revokeObjectUrlSpy = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });
    const anchorClickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const originalImage = global.Image;
    class MockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private currentSrc = '';
      get src(): string {
        return this.currentSrc;
      }
      set src(nextSrc: string) {
        this.currentSrc = nextSrc;
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }

    try {
      renderWithQuery(<ReceptionPointsScreen tenantSlug="pk-alpha" />);
      expect(await screen.findByText('Sảnh tiếp đón tầng 1')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Xem QR Sảnh tiếp đón tầng 1' }));

      const poster = await screen.findByTestId('reception-qr-poster');
      expect(poster).toHaveAttribute('data-qr-poster-size', 'A4');
      expect(poster).toHaveTextContent('PK-ALPHA');
      expect(poster).toHaveTextContent('Quét mã QR để lấy số thứ tự');
      expect(poster).toHaveTextContent('Sảnh tiếp đón tầng 1 · Khám tổng quát');
      expect(poster).toHaveTextContent('LOBBY-01 · Tầng 1 · Khu A');

      // Printable QRCodeSVG uses concrete hex colors rather than CSS variables.
      const qrSvg = within(poster).getByRole('img', {
        name: 'Mã QR check-in Sảnh tiếp đón tầng 1',
      });
      expect(qrSvg.innerHTML).not.toContain('var(--');
      expect(qrSvg.innerHTML).toMatch(/#[0-9a-f]{6}/i);

      // Toggle A5 poster size.
      const sizeGroup = screen.getByRole('group', { name: 'Chọn khổ giấy' });
      expect(sizeGroup.className).toContain('border-nt-rule-strong');
      const a5Button = screen.getByRole('button', { name: 'A5' });
      await user.click(a5Button);
      expect(a5Button).toHaveAttribute('aria-pressed', 'true');
      expect(a5Button.className).toContain('border-nt-rule-strong');
      expect(a5Button.className.split(/\s+/)).not.toContain('border-nt-rule');
      expect(poster).toHaveAttribute('data-qr-poster-size', 'A5');

      // Trigger window.print().
      await user.click(screen.getByRole('button', { name: 'In áp phích QR' }));
      expect(printSpy).toHaveBeenCalledTimes(1);

      // Export SVG download.
      await user.click(screen.getByRole('button', { name: 'Tải SVG' }));
      expect(createObjectUrlSpy).toHaveBeenCalled();
      expect(anchorClickSpy).toHaveBeenCalled();

      // Export PNG success path.
      global.Image = MockImage as unknown as typeof Image;
      const fillRect = jest.fn();
      const drawImage = jest.fn();
      const getContextSpy = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
        fillStyle: '',
        fillRect,
        drawImage,
      } as unknown as CanvasRenderingContext2D);
      jest
        .spyOn(HTMLCanvasElement.prototype, 'toBlob')
        .mockImplementation((callback: BlobCallback) => {
          callback(new Blob(['png-bytes'], { type: 'image/png' }));
        });

      await user.click(screen.getByRole('button', { name: 'Tải PNG' }));
      await waitFor(() => {
        expect(drawImage).toHaveBeenCalled();
      });
      expect(fillRect).toHaveBeenCalled();

      // Verify PNG export error surfaces an inline destructive alert when canvas 2D is unavailable.
      getContextSpy.mockReturnValue(null);
      await user.click(screen.getByRole('button', { name: 'Tải PNG' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Không thể tải xuống áp phích PNG. Vui lòng thử lại hoặc dùng định dạng SVG.'
      );
      expect(revokeObjectUrlSpy).toHaveBeenCalled();

      // Verify fallback labels when tenantCode, locationLabel, and serviceName are omitted.
      await user.click(screen.getByRole('button', { name: 'Xem QR Quầy phụ' }));
      const minimalPoster = await screen.findByTestId('reception-qr-poster');
      await waitFor(() => {
        expect(minimalPoster).toHaveTextContent('PK-ALPHA');
        expect(minimalPoster).toHaveTextContent('Quầy phụ · Tiếp đón chung');
        expect(minimalPoster).toHaveTextContent('LOBBY-03 · Khu vực tiếp đón');
      });
    } finally {
      global.Image = originalImage;
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });

  it('does not render print or SVG/PNG poster export controls for DYNAMIC or INACTIVE points', async () => {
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
              qrToken: 'tok-dyn',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-dyn',
              rotationSeconds: 60,
              remainingSeconds: 45,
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
      await screen.findByText('https://booking.nextturn.vn/pk-alpha/check-in?token=tok-dyn')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'In áp phích QR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải PNG' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải SVG' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xem QR Quầy phụ' }));
    expect(screen.getByText('Điểm tiếp đón đang đóng')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'In áp phích QR' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải PNG' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tải SVG' })).not.toBeInTheDocument();
  });

  it('displays an inline destructive alert when clipboard copy and fallback both fail', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockRejectedValue(new Error('Clipboard blocked')) },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: jest.fn().mockReturnValue(false),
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
              qrToken: 'tok-fail',
              checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-fail',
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

    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((el) => !el.hasAttribute('data-live-announcer'))).toBe(true);
    for (const alert of alerts) {
      expect(alert).toHaveTextContent(
        'Không thể sao chép đường dẫn tự động. Vui lòng sao chép thủ công.'
      );
    }
    expect(copyButton).toHaveTextContent('Sao chép đường dẫn');
  });
});
