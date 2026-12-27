import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { BookingPolicyDrawer } from '@/features/tenant-admin/schedule/booking-policy-drawer';

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('BookingPolicyDrawer', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders a loading skeleton, hides defaults on 500 error with disabled save, and recovers on retry', async () => {
    const user = userEvent.setup();
    let requestCount = 0;
    const initialResolver: { current: ((response: Response) => void) | null } = { current: null };
    const retryResolver: { current: ((response: Response) => void) | null } = { current: null };

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/calendar/settings') {
        requestCount += 1;
        if (requestCount === 1) {
          return new Promise<Response>((resolve) => {
            initialResolver.current = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          retryResolver.current = resolve;
        });
      }
      return new Response(JSON.stringify({ success: true, data: null }), { status: 200 });
    });

    renderWithQueryClient(<BookingPolicyDrawer tenantSlug="pk-alpha" open onClose={jest.fn()} />);

    const dialog = await screen.findByRole('dialog', { name: 'Chính sách đặt hẹn' });

    // Loading state: skeleton shown, no editable inputs, save disabled.
    expect(within(dialog).getByRole('status')).toHaveTextContent('Đang tải chính sách đặt hẹn…');
    expect(
      within(dialog).queryByLabelText(/Thời gian đặt trước tối thiểu/i)
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Lưu chính sách' })).toBeDisabled();

    // Resolve initial load with HTTP 500.
    initialResolver.current?.(
      new Response(
        JSON.stringify({
          success: false,
          message: 'Không thể kết nối máy chủ cấu hình lịch.',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Không thể kết nối máy chủ cấu hình lịch.');
    expect(
      within(dialog).queryByLabelText(/Thời gian đặt trước tối thiểu/i)
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Lưu chính sách' })).toBeDisabled();

    // Clicking retry triggers a refetch and returns to the loading skeleton while in flight.
    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Đang tải chính sách đặt hẹn…');
    });
    expect(within(dialog).getByRole('button', { name: 'Lưu chính sách' })).toBeDisabled();
    expect(requestCount).toBe(2);

    // Resolve retry with real tenant settings.
    retryResolver.current?.(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 6,
            maxAdvanceBookingDays: 45,
            cancellationDeadlineHours: 24,
            servicePointSelectionMode: 'NONE',
            updatedAt: '2026-12-20T09:00:00Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const leadTimeInput = await within(dialog).findByLabelText(/Thời gian đặt trước tối thiểu/i);
    await waitFor(() => {
      expect(leadTimeInput).toHaveValue(6);
      expect(within(dialog).getByLabelText(/Số ngày đặt trước tối đa/i)).toHaveValue(45);
      expect(within(dialog).getByLabelText(/Thời hạn khách tự hủy/i)).toHaveValue(24);
      expect(within(dialog).getByLabelText(/Chế độ chọn Điểm phục vụ/i)).toHaveValue('NONE');
    });

    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Lưu chính sách' })).toBeEnabled();
    expect(fetchSpy.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
  });

  it('shows fallback error message and blocks saving on network failure', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    renderWithQueryClient(<BookingPolicyDrawer tenantSlug="pk-alpha" open onClose={jest.fn()} />);

    const dialog = await screen.findByRole('dialog', { name: 'Chính sách đặt hẹn' });
    const alert = await within(dialog).findByRole('alert');

    expect(alert).toHaveTextContent('Không thể tải chính sách đặt hẹn. Vui lòng thử lại.');
    expect(within(dialog).getByRole('button', { name: 'Thử lại' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Lưu chính sách' })).toBeDisabled();
    expect(
      within(dialog).queryByLabelText(/Thời gian đặt trước tối thiểu/i)
    ).not.toBeInTheDocument();
  });

  it('announces client validation errors via LiveAnnouncerProvider on invalid policy submit without per-field role="alert"', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 30,
            cancellationDeadlineHours: 12,
            servicePointSelectionMode: 'OPTIONAL',
            updatedAt: '2026-12-20T09:00:00Z',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    renderWithQueryClient(
      <LiveAnnouncerProvider>
        <BookingPolicyDrawer tenantSlug="pk-alpha" open onClose={jest.fn()} />
      </LiveAnnouncerProvider>
    );

    const dialog = await screen.findByRole('dialog', { name: 'Chính sách đặt hẹn' });
    const maxDaysInput = await within(dialog).findByLabelText(/Số ngày đặt trước tối đa/i);
    await user.clear(maxDaysInput);
    await user.type(maxDaysInput, '0');
    await user.click(within(dialog).getByRole('button', { name: 'Lưu chính sách' }));

    const assertiveRegion = screen.getByRole('alert');
    await waitFor(() => {
      expect(assertiveRegion.textContent).toMatch(/^Có 1 lỗi cần kiểm tra: .+/);
    });

    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(
      within(dialog).getByRole('region', { name: 'Có 1 lỗi cần kiểm tra' })
    ).toBeInTheDocument();
    expect(maxDaysInput).toHaveAttribute('aria-invalid', 'true');
    const errorId = maxDaysInput.getAttribute('aria-describedby');
    expect(errorId).toBeTruthy();
    expect(document.getElementById(errorId!)).not.toHaveAttribute('role');
  });
});
