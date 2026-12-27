import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { SlotInspectorDrawer } from '@/features/tenant-admin/schedule/slot-inspector-drawer';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';

function renderWithQueryClient(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const sampleServices: ServiceItem[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-001',
    serviceName: 'Khám tổng quát',
    standardDuration: 30,
    price: 150000,
    status: 'ACTIVE',
  },
];

describe('SlotInspectorDrawer', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders error alert instead of empty-slots message on failure and recovers on retry', async () => {
    const user = userEvent.setup();
    let requestCount = 0;
    const retryResolver: { current: ((response: Response) => void) | null } = { current: null };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/calendar/slots?')) {
        requestCount += 1;
        if (requestCount === 1) {
          return new Response(
            JSON.stringify({
              success: false,
              message: 'Không thể truy vấn khung giờ lúc này.',
            }),
            { status: 500, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Promise<Response>((resolve) => {
          retryResolver.current = resolve;
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    renderWithQueryClient(
      <SlotInspectorDrawer
        tenantSlug="pk-alpha"
        open
        todayIso="2026-12-26"
        allServices={sampleServices}
        onClose={jest.fn()}
      />
    );

    const dialog = await screen.findByRole('dialog', { name: 'Kiểm tra khung giờ' });
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Không thể truy vấn khung giờ lúc này.');
    expect(
      within(dialog).queryByText('Không có khung giờ nào được tạo cho ngày đã chọn.')
    ).not.toBeInTheDocument();

    // Retry triggers a refetch and returns to the loading skeleton while in flight.
    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent('Đang tải danh sách khung giờ…');
    });
    expect(requestCount).toBe(2);

    retryResolver.current?.(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'slot-1',
              serviceId: 'svc-1',
              workDate: '2026-12-26',
              slotStart: '09:00:00',
              slotEnd: '09:30:00',
              capacityPerSlot: 3,
              bookedCount: 1,
              availableCount: 2,
              status: 'AVAILABLE',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    expect(await within(dialog).findByText('09:00 – 09:30')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows Vietnamese fallback error message on network error', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    renderWithQueryClient(
      <SlotInspectorDrawer
        tenantSlug="pk-alpha"
        open
        todayIso="2026-12-26"
        allServices={sampleServices}
        onClose={jest.fn()}
      />
    );

    const dialog = await screen.findByRole('dialog', { name: 'Kiểm tra khung giờ' });
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Không thể tải danh sách khung giờ. Vui lòng thử lại.');
    expect(
      within(dialog).queryByText('Không có khung giờ nào được tạo cho ngày đã chọn.')
    ).not.toBeInTheDocument();
  });
});
