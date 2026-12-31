import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import {
  addIsoDays,
  createShiftSchema,
  getTenantTodayIso,
  getTodayIso,
  resolveRecurrenceDates,
  SHIFT_CANCEL_BOOKED_TOOLTIP,
  SHIFT_CANCEL_SYS_005_MESSAGE,
} from './schedule.schema';
import { ShiftScheduleScreen } from './shift-schedule-screen';

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter hasMemory>{ui}</NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('schedule.schema recurrence helpers', () => {
  it('resolves recurrence dates with empty repeatDays as every day and enforces 90-day cap', () => {
    const everyDay = resolveRecurrenceDates({
      workDate: '2026-12-21',
      repeatUntil: '2026-12-23',
      repeatDays: [],
    });
    expect(everyDay).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);

    const mondayOnly = resolveRecurrenceDates({
      workDate: '2026-12-21',
      repeatUntil: '2026-12-28',
      repeatDays: ['MONDAY'],
    });
    expect(mondayOnly).toEqual(['2026-12-21', '2026-12-28']);

    const exactMax90Shifts = resolveRecurrenceDates({
      workDate: '2026-12-01',
      repeatUntil: addIsoDays('2026-12-01', 89),
      repeatDays: [],
    });
    expect(exactMax90Shifts).toHaveLength(90);

    const validAt89Offset = createShiftSchema.safeParse({
      staffId: 'stf-1',
      serviceId: 'svc-1',
      workDate: '2026-12-01',
      shiftStart: '08:00',
      shiftEnd: '12:00',
      repeatUntil: addIsoDays('2026-12-01', 89),
      repeatDays: [],
    });
    expect(validAt89Offset.success).toBe(true);

    const overCapAt90Offset = createShiftSchema.safeParse({
      staffId: 'stf-1',
      serviceId: 'svc-1',
      workDate: '2026-12-01',
      shiftStart: '08:00',
      shiftEnd: '12:00',
      repeatUntil: addIsoDays('2026-12-01', 90),
      repeatDays: [],
    });
    expect(overCapAt90Offset.success).toBe(false);

    const overCap = resolveRecurrenceDates({
      workDate: '2026-12-01',
      repeatUntil: addIsoDays('2026-12-01', 90),
      repeatDays: [],
    });
    expect(overCap).toEqual([]);
  });

  it('computes todayIso deterministically across UTC, America/Los_Angeles, Asia/Ho_Chi_Minh, and invalid timezone fallback', () => {
    const utcEveningBeforeMidnightVn = new Date('2026-12-20T18:30:00Z');
    expect(getTenantTodayIso(undefined, utcEveningBeforeMidnightVn)).toBe('2026-12-20');
    expect(getTodayIso(utcEveningBeforeMidnightVn)).toBe('2026-12-20');
    expect(getTenantTodayIso('UTC', utcEveningBeforeMidnightVn)).toBe('2026-12-20');
    expect(getTenantTodayIso('America/Los_Angeles', utcEveningBeforeMidnightVn)).toBe('2026-12-20');
    expect(getTenantTodayIso('Asia/Ho_Chi_Minh', utcEveningBeforeMidnightVn)).toBe('2026-12-21');
    expect(getTenantTodayIso('Invalid/Zone', utcEveningBeforeMidnightVn)).toBe('2026-12-20');
  });
});

describe('ShiftScheduleScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const today = getTodayIso();

  const sampleStaff = {
    success: true,
    data: {
      items: [
        {
          id: 'stf-1',
          staffCode: 'STF-001',
          fullName: 'Bác sĩ Lan',
          role: 'SERVICE_POINT',
          status: 'ACTIVE',
          assignedServices: [
            {
              id: 'svc-1',
              serviceCode: 'SVC-001',
              serviceName: 'Khám tổng quát',
              standardDuration: 30,
              price: 150000,
              status: 'ACTIVE',
            },
          ],
        },
      ],
      page: 1,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      clamped: false,
    },
  };

  const sampleServices = {
    success: true,
    data: {
      items: [
        {
          id: 'svc-1',
          serviceCode: 'SVC-001',
          serviceName: 'Khám tổng quát',
          standardDuration: 30,
          price: 150000,
          status: 'ACTIVE',
        },
      ],
      page: 1,
      size: 100,
      totalElements: 1,
      totalPages: 1,
      clamped: false,
    },
  };

  it('loads day slots on demand when cancelling, blocks booked shifts, renders COMPLETED read-only, and recovers from 500 SYS_005', async () => {
    const user = userEvent.setup();
    let slotRequestCount = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'sh-booked',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: today,
                shiftStart: '08:00:00',
                shiftEnd: '10:00:00',
                status: 'SCHEDULED',
              },
              {
                id: 'sh-clear',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: today,
                shiftStart: '13:00:00',
                shiftEnd: '15:00:00',
                status: 'SCHEDULED',
              },
              {
                id: 'sh-completed',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: today,
                shiftStart: '06:00:00',
                shiftEnd: '07:30:00',
                status: 'COMPLETED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.startsWith('/api/tenant/calendar/slots?')) {
        slotRequestCount += 1;
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'slot-1',
                serviceId: 'svc-1',
                workDate: today,
                slotStart: '08:00:00',
                slotEnd: '08:30:00',
                capacityPerSlot: 1,
                bookedCount: 1,
                availableCount: 0,
                status: 'BOOKED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/calendar/shifts/sh-clear/cancel' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'SYS_005',
            message: SHIFT_CANCEL_SYS_005_MESSAGE,
          }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: null }), { status: 200 });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    // No upfront N×7 slot preload requests on week load.
    expect(slotRequestCount).toBe(0);

    // Completed shift on today's date is read-only with "Hoàn thành" label and no action buttons.
    expect(screen.getByText('Hoàn thành')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Chỉnh sửa giờ ca 06:00' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy ca 06:00' })).not.toBeInTheDocument();

    // Clicking Hủy ca on booked shift loads slots on demand and disables confirmation with tooltip.
    await user.click(screen.getByRole('button', { name: 'Hủy ca 08:00' }));
    const bookedDialog = screen.getByRole('alertdialog');
    await waitFor(() => {
      expect(slotRequestCount).toBe(1);
      const confirmBtn = within(bookedDialog).getByRole('button', { name: 'Xác nhận hủy ca' });
      expect(confirmBtn).toBeDisabled();
      expect(confirmBtn).toHaveAttribute('title', SHIFT_CANCEL_BOOKED_TOOLTIP);
      expect(within(bookedDialog).getByRole('alert')).toHaveTextContent(
        SHIFT_CANCEL_BOOKED_TOOLTIP
      );
    });
    await user.click(within(bookedDialog).getByRole('button', { name: 'Hủy' }));

    // Clear shift opens confirmation, submits PUT /cancel, and recovers from 500 SYS_005.
    await user.click(screen.getByRole('button', { name: 'Hủy ca 13:00' }));
    const dialog = screen.getByRole('alertdialog');
    const clearConfirmBtn = within(dialog).getByRole('button', { name: 'Xác nhận hủy ca' });
    await waitFor(() => {
      expect(clearConfirmBtn).not.toBeDisabled();
    });
    await user.click(clearConfirmBtn);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(SHIFT_CANCEL_SYS_005_MESSAGE);
    });

    await user.click(within(dialog).getByRole('button', { name: 'Chỉnh sửa giờ' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa giờ ca làm việc' });
    expect(editDialog).toBeInTheDocument();

    const editStartField = within(editDialog).getByLabelText('Giờ bắt đầu').closest('div');
    const editEndField = within(editDialog).getByLabelText('Giờ kết thúc').closest('div');
    expect(editStartField?.className.split(/\s+/)).toContain('min-w-0');
    expect(editEndField?.className.split(/\s+/)).toContain('min-w-0');
    const editTimeGrid = editStartField?.parentElement;
    const editTimeGridClasses = editTimeGrid?.className.split(/\s+/) ?? [];
    expect(editTimeGridClasses).toContain('grid-cols-1');
    expect(editTimeGridClasses).toContain('gap-3');
    expect(editTimeGridClasses).toContain('sm:grid-cols-2');
    expect(editTimeGridClasses).not.toContain('grid-cols-2');
  });

  it('opens Booking Policy drawer, loads settings, and validates inputs', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/calendar/settings') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              minLeadTimeHours: 2,
              maxAdvanceBookingDays: 30,
              cancellationDeadlineHours: 12,
              servicePointSelectionMode: 'OPTIONAL',
              updatedAt: '2026-12-19 01:00:00',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Lịch ca làm việc')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Chính sách đặt hẹn/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Chính sách đặt hẹn' });
    expect(within(drawer).getByLabelText('Chế độ chọn Điểm phục vụ')).toHaveValue('OPTIONAL');
  });

  it('renders prerequisite links to services and staff when schedule matrix has zero active services and service points', async () => {
    const emptyPaginated = {
      success: true,
      data: {
        items: [],
        page: 1,
        size: 100,
        totalElements: 0,
        totalPages: 0,
        clamped: false,
      },
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?') || url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(emptyPaginated), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);

    expect(
      await screen.findByText('Chưa có dịch vụ và Điểm phục vụ đang hoạt động để hiển thị lịch.')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tạo dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
    expect(screen.getByRole('link', { name: 'Tạo Điểm phục vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/staff'
    );
  });

  it('renders a direct link to staff in CreateShiftDrawer when the selected service point has zero assigned active services', async () => {
    const user = userEvent.setup();
    const unassignedStaff = {
      success: true,
      data: {
        items: [
          {
            id: 'stf-unassigned',
            staffCode: 'STF-002',
            fullName: 'Bác sĩ Minh',
            role: 'SERVICE_POINT',
            status: 'ACTIVE',
            assignedServices: [],
          },
        ],
        page: 1,
        size: 100,
        totalElements: 1,
        totalPages: 1,
        clamped: false,
      },
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(unassignedStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
    expect(await screen.findByText('Bác sĩ Minh')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Tạo ca làm việc/i }));
    const drawer = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    const staffLink = within(drawer).getByRole('link', { name: 'Phân công tại Nhân sự' });
    expect(staffLink).toHaveAttribute('href', '/pk-alpha/tenant/staff');

    const createStartField = within(drawer).getByLabelText('Giờ bắt đầu').closest('div');
    const createEndField = within(drawer).getByLabelText('Giờ kết thúc').closest('div');
    expect(createStartField?.className.split(/\s+/)).toContain('min-w-0');
    expect(createEndField?.className.split(/\s+/)).toContain('min-w-0');
    const createTimeGrid = createStartField?.parentElement;
    const createTimeGridClasses = createTimeGrid?.className.split(/\s+/) ?? [];
    expect(createTimeGridClasses).toContain('grid-cols-1');
    expect(createTimeGridClasses).toContain('gap-3');
    expect(createTimeGridClasses).toContain('sm:grid-cols-2');
    expect(createTimeGridClasses).not.toContain('grid-cols-2');
  });

  describe('week calendar horizontal wheel scrolling', () => {
    function mockCalendarScrollMetrics(
      element: HTMLElement,
      metrics: { scrollWidth: number; clientWidth: number; scrollLeft?: number }
    ) {
      Object.defineProperty(element, 'scrollWidth', {
        configurable: true,
        value: metrics.scrollWidth,
      });
      Object.defineProperty(element, 'clientWidth', {
        configurable: true,
        value: metrics.clientWidth,
      });
      element.scrollLeft = metrics.scrollLeft ?? 0;
    }

    function dispatchWheel(element: HTMLElement, init: WheelEventInit) {
      const event = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        ...init,
      });
      element.dispatchEvent(event);
      return event;
    }

    function mockMinimalScheduleApis() {
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith('/api/tenant/staff?')) {
          return new Response(JSON.stringify(sampleStaff), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.startsWith('/api/tenant/services?')) {
          return new Response(JSON.stringify(sampleServices), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      });
    }

    it('registers a non-passive wheel listener and scrolls horizontally when overflowing', async () => {
      mockMinimalScheduleApis();
      const addListenerSpy = jest.spyOn(HTMLElement.prototype, 'addEventListener');

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      expect(addListenerSpy).toHaveBeenCalledWith(
        'wheel',
        expect.any(Function),
        expect.objectContaining({ passive: false })
      );

      mockCalendarScrollMetrics(scrollContainer, {
        scrollWidth: 1050,
        clientWidth: 650,
        scrollLeft: 0,
      });

      const rightEvent = dispatchWheel(scrollContainer, { deltaY: 120, deltaX: 0, deltaMode: 0 });
      expect(rightEvent.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(120);

      const leftEvent = dispatchWheel(scrollContainer, { deltaY: -50, deltaX: 0, deltaMode: 0 });
      expect(leftEvent.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(70);
    });

    it('does not intercept wheel events when the calendar does not overflow horizontally', async () => {
      mockMinimalScheduleApis();

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      mockCalendarScrollMetrics(scrollContainer, {
        scrollWidth: 1050,
        clientWidth: 1200,
        scrollLeft: 0,
      });

      const event = dispatchWheel(scrollContainer, { deltaY: 100, deltaX: 0, deltaMode: 0 });
      expect(event.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(0);
    });

    it('allows vertical scroll chaining past left and right scroll boundaries', async () => {
      mockMinimalScheduleApis();

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      mockCalendarScrollMetrics(scrollContainer, {
        scrollWidth: 1050,
        clientWidth: 650,
        scrollLeft: 0,
      });

      // At left edge (0): scrolling further up/left chains to outer viewport.
      const pastLeft = dispatchWheel(scrollContainer, { deltaY: -80, deltaX: 0, deltaMode: 0 });
      expect(pastLeft.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(0);

      // Scroll all the way to the right edge (maxScrollLeft = 400).
      const toEnd = dispatchWheel(scrollContainer, { deltaY: 600, deltaX: 0, deltaMode: 0 });
      expect(toEnd.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(400);

      // At right edge (400): scrolling further down/right chains to outer viewport.
      const pastRight = dispatchWheel(scrollContainer, { deltaY: 100, deltaX: 0, deltaMode: 0 });
      expect(pastRight.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(400);

      // Scrolling back inward from right edge scrolls horizontally again.
      const backLeft = dispatchWheel(scrollContainer, { deltaY: -90, deltaX: 0, deltaMode: 0 });
      expect(backLeft.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(310);
    });

    it('preserves native horizontal trackpad gestures and browser zoom gestures', async () => {
      mockMinimalScheduleApis();

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      mockCalendarScrollMetrics(scrollContainer, {
        scrollWidth: 1050,
        clientWidth: 650,
        scrollLeft: 100,
      });

      // Predominantly horizontal trackpad gesture.
      const trackpadHorizontal = dispatchWheel(scrollContainer, {
        deltaX: 80,
        deltaY: 20,
        deltaMode: 0,
      });
      expect(trackpadHorizontal.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(100);

      // Pure horizontal gesture.
      const pureHorizontal = dispatchWheel(scrollContainer, {
        deltaX: 40,
        deltaY: 0,
        deltaMode: 0,
      });
      expect(pureHorizontal.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(100);

      // Ctrl + wheel zoom.
      const ctrlZoom = dispatchWheel(scrollContainer, {
        deltaY: -100,
        deltaX: 0,
        ctrlKey: true,
        deltaMode: 0,
      });
      expect(ctrlZoom.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(100);

      // Meta + wheel zoom.
      const metaZoom = dispatchWheel(scrollContainer, {
        deltaY: 100,
        deltaX: 0,
        metaKey: true,
        deltaMode: 0,
      });
      expect(metaZoom.defaultPrevented).toBe(false);
      expect(scrollContainer.scrollLeft).toBe(100);
    });

    it('normalizes line and page deltaMode wheel events into pixel horizontal scroll', async () => {
      mockMinimalScheduleApis();

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      mockCalendarScrollMetrics(scrollContainer, {
        scrollWidth: 1500,
        clientWidth: 500,
        scrollLeft: 0,
      });

      // DOM_DELTA_LINE (1): 3 lines * 32px = 96px.
      const lineWheel = dispatchWheel(scrollContainer, { deltaY: 3, deltaX: 0, deltaMode: 1 });
      expect(lineWheel.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(96);

      // DOM_DELTA_PAGE (2): 1 page * clientWidth (500px) = 500px -> 596px.
      const pageWheel = dispatchWheel(scrollContainer, { deltaY: 1, deltaX: 0, deltaMode: 2 });
      expect(pageWheel.defaultPrevented).toBe(true);
      expect(scrollContainer.scrollLeft).toBe(596);
    });

    it('exposes a keyboard-focusable scroll region and semantic th scope="row" headers across staff and service pivots', async () => {
      const user = userEvent.setup();
      mockMinimalScheduleApis();

      renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
      expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

      const scrollContainer = screen.getByTestId('schedule-calendar-scroll');
      expect(scrollContainer).toHaveAttribute('role', 'region');
      expect(scrollContainer).toHaveAttribute('tabindex', '0');
      expect(scrollContainer.getAttribute('aria-label')).toMatch(
        /^Bảng lịch ca làm việc theo Điểm phục vụ tuần /
      );
      expect(scrollContainer).toHaveClass(
        'overflow-x-auto',
        'overscroll-x-contain',
        'sm:scroll-pl-[var(--scroll-sticky-start)]',
        'focus-visible:outline-2',
        'focus-visible:outline-offset-2',
        'focus-visible:outline-nt-focus-ring'
      );
      expect(scrollContainer.style.getPropertyValue('--scroll-sticky-start')).toBe('218px');

      const staffRowHeader = screen.getByRole('rowheader', { name: /Bác sĩ Lan/ });
      expect(staffRowHeader.tagName).toBe('TH');
      expect(staffRowHeader).toHaveAttribute('scope', 'row');
      expect(staffRowHeader).toHaveClass('text-left', 'font-normal', 'sm:sticky', 'sm:left-0');

      const tbody = scrollContainer.querySelector('tbody');
      expect(tbody).toHaveClass(
        '[&_tr:last-child>td]:border-b-0',
        '[&_tr:last-child>th]:border-b-0'
      );

      await user.click(screen.getByRole('button', { name: 'Dịch vụ x Ngày' }));
      expect(await screen.findByRole('rowheader', { name: /Khám tổng quát/ })).toHaveAttribute(
        'scope',
        'row'
      );
      expect(scrollContainer.getAttribute('aria-label')).toMatch(
        /^Bảng lịch ca làm việc theo dịch vụ tuần /
      );
    });
  });

  it('renders CANCELLED shift cards with opaque high-contrast surface, dashed border, and strikethrough time', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'sh-cancelled',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: today,
                shiftStart: '09:00:00',
                shiftEnd: '11:00:00',
                status: 'CANCELLED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    const { container } = renderWithProviders(
      <ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />
    );

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    const cancelledCard = container.querySelector('[data-shift-status="CANCELLED"]');
    expect(cancelledCard).not.toBeNull();
    expect(cancelledCard).toHaveClass('bg-nt-well', 'border-dashed', 'text-nt-ink-muted');
    expect(cancelledCard).not.toHaveClass('opacity-65');
    expect(cancelledCard).not.toHaveClass('bg-nt-well/60');

    const timeLabel = within(cancelledCard as HTMLElement).getByText('09:00–11:00');
    expect(timeLabel).toHaveClass('line-through');
    expect(within(cancelledCard as HTMLElement).getByText('Đã hủy')).toBeInTheDocument();
  });

  it('renders past-day headers, past-day cells, and read-only status labels with high-contrast tokens', async () => {
    const fixedToday = '2026-12-23'; // Wednesday: Mon 2026-12-21 & Tue 2026-12-22 are past
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'sh-completed-past',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: '2026-12-21',
                shiftStart: '08:00:00',
                shiftEnd: '12:00:00',
                status: 'COMPLETED',
              },
              {
                id: 'sh-cancelled-past',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: '2026-12-22',
                shiftStart: '13:00:00',
                shiftEnd: '17:00:00',
                status: 'CANCELLED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    const { container } = renderWithProviders(
      <ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={fixedToday} />
    );

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    const columnHeaders = Array.from(container.querySelectorAll('thead th'));
    expect(columnHeaders).toHaveLength(8);
    // Mon & Tue (past)
    expect(columnHeaders[1]).toHaveClass('bg-nt-well', 'text-nt-ink');
    expect(columnHeaders[1]).not.toHaveClass('bg-nt-well/60');
    expect(columnHeaders[2]).toHaveClass('bg-nt-well', 'text-nt-ink');
    expect(columnHeaders[2]).not.toHaveClass('bg-nt-well/60');
    // Wed (today)
    expect(columnHeaders[3]).toHaveClass('bg-nt-brand-wash/60', 'text-nt-brand');
    expect(columnHeaders[3]).not.toHaveClass('bg-nt-well', 'text-nt-ink');
    // Thu (future)
    expect(columnHeaders[4]).not.toHaveClass('bg-nt-well', 'text-nt-ink', 'bg-nt-brand-wash/60');

    const dataCells = Array.from(container.querySelectorAll('tbody tr:first-child td'));
    expect(dataCells).toHaveLength(7);
    // Mon & Tue (past)
    expect(dataCells[0]).toHaveClass('bg-nt-well/70');
    expect(dataCells[0]).not.toHaveClass('bg-nt-well/40');
    expect(dataCells[1]).toHaveClass('bg-nt-well/70');
    expect(dataCells[1]).not.toHaveClass('bg-nt-well/40');
    // Wed (today) & Thu (future)
    expect(dataCells[2]).not.toHaveClass('bg-nt-well/70');
    expect(dataCells[3]).not.toHaveClass('bg-nt-well/70');

    const completedLabel = screen.getByText('Hoàn thành');
    expect(completedLabel).toHaveClass('text-nt-ink-muted');
    expect(completedLabel).not.toHaveClass('text-nt-ink-subtle');

    const cancelledLabel = screen.getByText('Đã hủy');
    expect(cancelledLabel).toHaveClass('text-nt-ink-muted');
    expect(cancelledLabel).not.toHaveClass('text-nt-ink-subtle');
  });

  it('exposes role="status" on shift batch count and role="alert" on the 90-shift cap warning in CreateShiftDrawer', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
    await user.click(await screen.findByRole('button', { name: /Tạo ca làm việc/i }));
    const dialog = await screen.findByRole('dialog');

    const batchStatus = within(dialog).getByRole('status');
    expect(batchStatus).toHaveTextContent('Sẽ tạo 1 ca');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    const repeatUntilInput = within(dialog).getByLabelText(
      'Lặp lại đến ngày (không bắt buộc, tối đa 90 ngày)'
    );
    await user.type(repeatUntilInput, addIsoDays(today, 95));

    const capAlert = await within(dialog).findByRole('alert');
    expect(capAlert).toHaveTextContent(
      'Mỗi lần tạo tối đa 90 ca làm việc. Vui lòng rút ngắn khoảng lặp.'
    );
  });

  it('hides decorative CalendarClock icons beside Time Slot ranges in SlotInspectorDrawer', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/slots?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'slot-1',
                serviceId: 'svc-1',
                workDate: today,
                slotStart: '08:00:00',
                slotEnd: '08:30:00',
                capacityPerSlot: 2,
                bookedCount: 1,
                availableCount: 1,
                status: 'AVAILABLE',
              },
              {
                id: 'slot-2',
                serviceId: 'svc-1',
                workDate: today,
                slotStart: '08:30:00',
                slotEnd: '09:00:00',
                capacityPerSlot: 2,
                bookedCount: 0,
                availableCount: 2,
                status: 'AVAILABLE',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);
    await user.click(await screen.findByRole('button', { name: /Kiểm tra khung giờ/i }));

    const drawer = await screen.findByRole('dialog', { name: 'Kiểm tra khung giờ' });
    const firstSlotTime = await within(drawer).findByText('08:00 – 08:30');
    const secondSlotTime = within(drawer).getByText('08:30 – 09:00');

    const firstIcon = firstSlotTime.parentElement?.querySelector('svg');
    const secondIcon = secondSlotTime.parentElement?.querySelector('svg');
    expect(firstIcon).not.toBeNull();
    expect(secondIcon).not.toBeNull();
    expect(firstIcon).toHaveAttribute('aria-hidden', 'true');
    expect(secondIcon).toHaveAttribute('aria-hidden', 'true');
  });

  it('guards CreateShiftDrawer against dirty dismissal (including toggleRepeatDay) and in-flight close', async () => {
    const user = userEvent.setup();
    const fixedToday = '2026-12-28'; // Monday: 2026-12-28..2026-12-31 always includes T2
    const createShiftResolver: { current: ((response: Response) => void) | null } = {
      current: null,
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/calendar/shifts' && init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          createShiftResolver.current = resolve;
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={fixedToday} />);
    await user.click(await screen.findByRole('button', { name: /Tạo ca làm việc/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });

    // Fill repeatUntil and toggle a repeat day -> marks form dirty.
    const weekdayGroup = within(dialog).getByRole('group', { name: /Các ngày trong tuần/i });
    expect(within(weekdayGroup).getAllByRole('button')).toHaveLength(7);

    const repeatUntilInput = within(dialog).getByLabelText(
      'Lặp lại đến ngày (không bắt buộc, tối đa 90 ngày)'
    );
    await user.type(repeatUntilInput, addIsoDays(fixedToday, 3));
    const mondayBtn = within(weekdayGroup).getByRole('button', { name: 'T2' });
    await user.click(mondayBtn);
    expect(mondayBtn).toHaveAttribute('aria-pressed', 'true');

    // Clicking Cancel prompts confirmation instead of closing.
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Bỏ các thay đổi chưa lưu?');
    await user.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    // Submitting locks close buttons while the save mutation is pending.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo ca làm việc' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Hủy' })).toBeDisabled();
      expect(within(dialog).getByRole('button', { name: 'Đóng bảng chi tiết' })).toBeDisabled();
    });

    // Pressing Escape while pending does not close or show ConfirmDialog.
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Tạo ca làm việc' })).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    // Settling the mutation with an error keeps the drawer open and shows the error alert.
    createShiftResolver.current?.(
      new Response(JSON.stringify({ success: false, message: 'Ca làm việc bị trùng.' }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      })
    );
    expect(await within(dialog).findByText('Ca làm việc bị trùng.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Hủy' })).toBeEnabled();
  });

  it('renders + Thêm ca only in active today/future cells across staff and service pivots and syncs header button to future week Monday', async () => {
    const user = userEvent.setup();
    const fixedToday = '2026-12-23'; // Wednesday (week: Mon 21 .. Sun 27)
    const multiStaff = {
      success: true,
      data: {
        items: [
          {
            id: 'stf-active',
            staffCode: 'STF-001',
            fullName: 'Bác sĩ Lan',
            role: 'SERVICE_POINT',
            status: 'ACTIVE',
            assignedServices: [
              {
                id: 'svc-active',
                serviceCode: 'SVC-001',
                serviceName: 'Khám tổng quát',
                standardDuration: 30,
                price: 150000,
                status: 'ACTIVE',
              },
            ],
          },
          {
            id: 'stf-inactive',
            staffCode: 'STF-002',
            fullName: 'Bác sĩ Cũ',
            role: 'SERVICE_POINT',
            status: 'INACTIVE',
            assignedServices: [],
          },
        ],
        page: 1,
        size: 100,
        totalElements: 2,
        totalPages: 1,
        clamped: false,
      },
    };

    const multiServices = {
      success: true,
      data: {
        items: [
          {
            id: 'svc-active',
            serviceCode: 'SVC-001',
            serviceName: 'Khám tổng quát',
            standardDuration: 30,
            price: 150000,
            status: 'ACTIVE',
          },
          {
            id: 'svc-inactive',
            serviceCode: 'SVC-002',
            serviceName: 'Dịch vụ ngưng',
            standardDuration: 30,
            price: 100000,
            status: 'INACTIVE',
          },
        ],
        page: 1,
        size: 100,
        totalElements: 2,
        totalPages: 1,
        clamped: false,
      },
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(multiStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(multiServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'sh-inactive',
                staffId: 'stf-inactive',
                staffCode: 'STF-002',
                staffFullName: 'Bác sĩ Cũ',
                serviceId: 'svc-inactive',
                serviceName: 'Dịch vụ ngưng',
                workDate: fixedToday,
                shiftStart: '08:00:00',
                shiftEnd: '10:00:00',
                status: 'SCHEDULED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={fixedToday} />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Cũ')).toBeInTheDocument();

    // Past days (21/12, 22/12) and inactive row (Bác sĩ Cũ) have NO + Thêm ca triggers.
    expect(
      screen.queryByRole('button', { name: 'Thêm ca cho Bác sĩ Lan ngày 21/12' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Thêm ca cho Bác sĩ Lan ngày 22/12' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Thêm ca cho Bác sĩ Cũ/ })).not.toBeInTheDocument();

    // Active row today (23/12) and future (24/12..27/12) render + Thêm ca triggers (5 cells).
    const staffQuickAddButtons = screen.getAllByRole('button', {
      name: /^Thêm ca cho Bác sĩ Lan ngày /,
    });
    expect(staffQuickAddButtons).toHaveLength(5);

    // Clicking Thursday 24/12 prefills staff and workDate.
    await user.click(screen.getByRole('button', { name: 'Thêm ca cho Bác sĩ Lan ngày 24/12' }));
    const staffDialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    expect(within(staffDialog).getByLabelText('Điểm phục vụ')).toHaveValue('stf-active');
    expect(within(staffDialog).getByLabelText('Dịch vụ')).toHaveValue('svc-active');
    expect(within(staffDialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-24');
    await user.click(within(staffDialog).getByRole('button', { name: 'Hủy' }));

    // Navigating to next week syncs header "Tạo ca làm việc" to next week's Monday (2026-12-28).
    await user.click(screen.getByRole('button', { name: 'Tuần sau' }));
    await user.click(screen.getByRole('button', { name: 'Tạo ca làm việc' }));
    const futureHeaderDialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    expect(within(futureHeaderDialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-28');
    await user.click(within(futureHeaderDialog).getByRole('button', { name: 'Hủy' }));

    // Returning to current week and switching to service pivot renders triggers only for active service.
    await user.click(screen.getByRole('button', { name: 'Hôm nay' }));
    await user.click(screen.getByRole('button', { name: 'Dịch vụ x Ngày' }));
    expect(await screen.findByRole('rowheader', { name: /Khám tổng quát/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Thêm ca cho Dịch vụ ngưng/ })
    ).not.toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /^Thêm ca cho Khám tổng quát ngày / })
    ).toHaveLength(5);
  });

  it('filters service points in service pivot mode, auto-selects when one matches, and links to Nhân sự when none match', async () => {
    const user = userEvent.setup();
    const fixedToday = '2026-12-23';

    const staffPayload = {
      success: true,
      data: {
        items: [
          {
            id: 'stf-1',
            staffCode: 'STF-001',
            fullName: 'Bác sĩ Lan',
            role: 'SERVICE_POINT',
            status: 'ACTIVE',
            assignedServices: [
              {
                id: 'svc-one',
                serviceCode: 'SVC-001',
                serviceName: 'Khám nội',
                standardDuration: 30,
                price: 150000,
                status: 'ACTIVE',
              },
              {
                id: 'svc-two',
                serviceCode: 'SVC-002',
                serviceName: 'Khám ngoại',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
            ],
          },
          {
            id: 'stf-2',
            staffCode: 'STF-002',
            fullName: 'Bác sĩ Hùng',
            role: 'SERVICE_POINT',
            status: 'ACTIVE',
            assignedServices: [
              {
                id: 'svc-two',
                serviceCode: 'SVC-002',
                serviceName: 'Khám ngoại',
                standardDuration: 30,
                price: 200000,
                status: 'ACTIVE',
              },
            ],
          },
        ],
        page: 1,
        size: 100,
        totalElements: 2,
        totalPages: 1,
        clamped: false,
      },
    };

    const servicesPayload = {
      success: true,
      data: {
        items: [
          {
            id: 'svc-one',
            serviceCode: 'SVC-001',
            serviceName: 'Khám nội',
            standardDuration: 30,
            price: 150000,
            status: 'ACTIVE',
          },
          {
            id: 'svc-two',
            serviceCode: 'SVC-002',
            serviceName: 'Khám ngoại',
            standardDuration: 30,
            price: 200000,
            status: 'ACTIVE',
          },
          {
            id: 'svc-none',
            serviceCode: 'SVC-003',
            serviceName: 'Siêu âm',
            standardDuration: 30,
            price: 250000,
            status: 'ACTIVE',
          },
        ],
        page: 1,
        size: 100,
        totalElements: 3,
        totalPages: 1,
        clamped: false,
      },
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(staffPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(servicesPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={fixedToday} />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Dịch vụ x Ngày' }));
    expect(await screen.findByRole('rowheader', { name: /Khám nội/ })).toBeInTheDocument();

    // 1. Service with 1 eligible service point auto-selects service point and service.
    await user.click(screen.getByRole('button', { name: 'Thêm ca cho Khám nội ngày 24/12' }));
    const oneMatchDialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    const oneMatchStaffSelect = within(oneMatchDialog).getByLabelText('Điểm phục vụ');
    expect(oneMatchStaffSelect).toHaveValue('stf-1');
    expect(within(oneMatchStaffSelect).queryByText(/Bác sĩ Hùng/)).not.toBeInTheDocument();
    expect(within(oneMatchDialog).getByLabelText('Dịch vụ')).toHaveValue('svc-one');
    expect(within(oneMatchDialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-24');
    await user.click(within(oneMatchDialog).getByRole('button', { name: 'Hủy' }));

    // 2. Service with 2 eligible service points shows both and preselects service when user picks one.
    await user.click(screen.getByRole('button', { name: 'Thêm ca cho Khám ngoại ngày 25/12' }));
    const twoMatchDialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    const twoMatchStaffSelect = within(twoMatchDialog).getByLabelText('Điểm phục vụ');
    expect(twoMatchStaffSelect).toHaveValue('');
    await user.selectOptions(twoMatchStaffSelect, 'stf-1');
    await waitFor(() => {
      expect(within(twoMatchDialog).getByLabelText('Dịch vụ')).toHaveValue('svc-two');
    });
    await user.click(within(twoMatchDialog).getByRole('button', { name: 'Hủy' }));
    await user.click(await screen.findByRole('button', { name: 'Bỏ thay đổi' }));

    // 3. Service with 0 eligible service points displays inline guidance link to Nhân sự and disables submit.
    await user.click(screen.getByRole('button', { name: 'Thêm ca cho Siêu âm ngày 26/12' }));
    const zeroMatchDialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    expect(
      within(zeroMatchDialog).getByText(
        'Chưa có Điểm phục vụ đang hoạt động nào được phân công dịch vụ này.'
      )
    ).toBeInTheDocument();
    expect(
      within(zeroMatchDialog).getByRole('link', { name: 'Phân công tại Nhân sự' })
    ).toHaveAttribute('href', '/pk-alpha/tenant/staff');
    expect(within(zeroMatchDialog).getByRole('button', { name: 'Tạo ca làm việc' })).toBeDisabled();
    expect(
      within(zeroMatchDialog).getByRole('button', { name: 'Lưu & tạo ca tiếp' })
    ).toBeDisabled();
  });

  it('supports continuous Lưu & tạo ca tiếp authoring, disables it for recurrence, and keeps workDate intact on CAL_010 conflict', async () => {
    const user = userEvent.setup();
    const fixedToday = '2026-12-23';
    const createdShifts: Array<{
      id: string;
      staffId: string;
      staffCode: string;
      staffFullName: string;
      serviceId: string;
      serviceName: string;
      workDate: string;
      shiftStart: string;
      shiftEnd: string;
      status: 'SCHEDULED';
    }> = [];
    const postPayloads: Array<Record<string, unknown>> = [];
    let shouldFailNextPost = false;

    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(JSON.stringify({ success: true, data: createdShifts }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/calendar/shifts' && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        postPayloads.push(body);
        if (shouldFailNextPost) {
          shouldFailNextPost = false;
          return new Response(
            JSON.stringify({
              success: false,
              errorCode: 'CAL_010',
              message:
                'Ca làm việc bị trùng khung giờ với một ca khác đã tồn tại. Không có ca nào được tạo trong lô này.',
            }),
            { status: 409, headers: { 'content-type': 'application/json' } }
          );
        }
        const created = {
          id: `sh-${createdShifts.length + 1}`,
          staffId: String(body.staffId),
          staffCode: 'STF-001',
          staffFullName: 'Bác sĩ Lan',
          serviceId: String(body.serviceId),
          serviceName: 'Khám tổng quát',
          workDate: String(body.workDate),
          shiftStart: `${String(body.shiftStart)}:00`,
          shiftEnd: `${String(body.shiftEnd)}:00`,
          status: 'SCHEDULED' as const,
        };
        createdShifts.push(created);
        return new Response(JSON.stringify({ success: true, data: [created] }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), { status: 200 });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={fixedToday} />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    // Open from Thursday 24/12 cell.
    await user.click(screen.getByRole('button', { name: 'Thêm ca cho Bác sĩ Lan ngày 24/12' }));
    const dialog = await screen.findByRole('dialog', { name: 'Tạo ca làm việc' });
    expect(within(dialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-24');

    // Click "Lưu & tạo ca tiếp": saves 24/12, refreshes matrix, keeps drawer open, advances to 25/12.
    await user.click(within(dialog).getByRole('button', { name: 'Lưu & tạo ca tiếp' }));

    await waitFor(() => {
      expect(
        within(dialog).getByText('Đã tạo 1 ca ngày 24/12. Sẵn sàng tạo ca tiếp theo.')
      ).toBeInTheDocument();
    });
    expect(within(dialog).getByLabelText('Điểm phục vụ')).toHaveValue('stf-1');
    expect(within(dialog).getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(within(dialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-25');
    expect(within(dialog).getByLabelText('Giờ bắt đầu')).toHaveValue('08:00');
    expect(within(dialog).getByLabelText('Giờ kết thúc')).toHaveValue('12:00');
    expect(postPayloads[0]).toMatchObject({
      staffId: 'stf-1',
      serviceId: 'svc-1',
      workDate: '2026-12-24',
      shiftStart: '08:00',
      shiftEnd: '12:00',
    });

    // Newly saved shift renders in the matrix behind the open drawer.
    await waitFor(() => {
      expect(screen.getByText('08:00–12:00')).toBeInTheDocument();
    });

    // Editing a field clears the inline confirmation banner.
    const startInput = within(dialog).getByLabelText('Giờ bắt đầu');
    await user.clear(startInput);
    await user.type(startInput, '09:00');
    expect(
      within(dialog).queryByText('Đã tạo 1 ca ngày 24/12. Sẵn sàng tạo ca tiếp theo.')
    ).not.toBeInTheDocument();

    // Setting repeatUntil disables "Lưu & tạo ca tiếp" while keeping "Tạo ca làm việc" enabled.
    const repeatUntilInput = within(dialog).getByLabelText(
      'Lặp lại đến ngày (không bắt buộc, tối đa 90 ngày)'
    );
    await user.type(repeatUntilInput, '2026-12-27');
    expect(within(dialog).getByRole('button', { name: 'Lưu & tạo ca tiếp' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Tạo ca làm việc' })).toBeEnabled();

    // Clearing repeatUntil re-enables "Lưu & tạo ca tiếp".
    await user.clear(repeatUntilInput);
    expect(within(dialog).getByRole('button', { name: 'Lưu & tạo ca tiếp' })).toBeEnabled();

    // Backend CAL_010 conflict keeps workDate at 2026-12-25 and form values intact.
    shouldFailNextPost = true;
    await user.click(within(dialog).getByRole('button', { name: 'Lưu & tạo ca tiếp' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('alert')).toHaveTextContent(
        'Ca làm việc bị trùng khung giờ với một ca khác đã tồn tại.'
      );
    });
    expect(within(dialog).getByLabelText('Ngày làm việc')).toHaveValue('2026-12-25');
    expect(within(dialog).getByLabelText('Giờ bắt đầu')).toHaveValue('09:00');

    // Primary "Tạo ca làm việc" saves and closes the drawer.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo ca làm việc' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Tạo ca làm việc' })).not.toBeInTheDocument();
    });
    expect(createdShifts).toHaveLength(2);
  });

  it('shows QueryErrorBanner with retry on prerequisite query failures and suppresses missing-setup prompts', async () => {
    const user = userEvent.setup();
    let staffAttempts = 0;
    let serviceAttempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        staffAttempts += 1;
        if (staffAttempts === 1) {
          return new Response(JSON.stringify({ success: false, message: 'Lỗi tải nhân sự.' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        serviceAttempts += 1;
        if (serviceAttempts === 1) {
          return new Response(JSON.stringify({ success: false, message: 'Lỗi tải dịch vụ.' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);

    const servicePointsBanner = await screen.findByTestId('schedule-service-points-error');
    const servicesBanner = await screen.findByTestId('schedule-services-error');
    expect(servicePointsBanner).toHaveTextContent('Lỗi tải nhân sự.');
    expect(servicesBanner).toHaveTextContent('Lỗi tải dịch vụ.');
    expect(screen.queryByRole('link', { name: 'Tạo dịch vụ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tạo Điểm phục vụ' })).not.toBeInTheDocument();

    await user.click(within(servicePointsBanner).getByRole('button', { name: 'Thử lại' }));
    await user.click(within(servicesBanner).getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-service-points-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('schedule-services-error')).not.toBeInTheDocument();
  });

  it('shows inline retry in CancelShiftDialog when daySlotsQuery fails and re-runs slot check', async () => {
    const user = userEvent.setup();
    let slotsAttempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaff), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?')) {
        return new Response(JSON.stringify(sampleServices), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts?')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'shift-1',
                staffId: 'stf-1',
                staffCode: 'STF-001',
                staffFullName: 'Bác sĩ Lan',
                serviceId: 'svc-1',
                serviceName: 'Khám tổng quát',
                workDate: today,
                shiftStart: '08:00:00',
                shiftEnd: '12:00:00',
                status: 'SCHEDULED',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.startsWith('/api/tenant/calendar/slots?')) {
        slotsAttempts += 1;
        if (slotsAttempts === 1) {
          return new Response(
            JSON.stringify({ success: false, message: 'Không thể kiểm tra khung giờ.' }),
            { status: 500, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<ShiftScheduleScreen tenantSlug="pk-alpha" initialTodayIso={today} />);

    await user.click(await screen.findByRole('button', { name: /Hủy ca/i }));

    const alertDialog = await screen.findByRole('alertdialog');
    expect(
      await within(alertDialog).findByText('Không thể kiểm tra khung giờ.')
    ).toBeInTheDocument();
    expect(within(alertDialog).getByRole('button', { name: 'Xác nhận hủy ca' })).toBeDisabled();

    await user.click(within(alertDialog).getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(within(alertDialog).getByRole('button', { name: 'Xác nhận hủy ca' })).toBeEnabled();
    });
    expect(slotsAttempts).toBe(2);
  });
});
