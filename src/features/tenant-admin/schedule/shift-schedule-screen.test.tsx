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
      <NuqsTestingAdapter>{ui}</NuqsTestingAdapter>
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

  it('computes todayIso deterministically in Asia/Ho_Chi_Minh timezone across UTC midnight', () => {
    const utcEveningBeforeMidnightVn = new Date('2026-12-20T18:30:00Z');
    expect(getTenantTodayIso('Asia/Ho_Chi_Minh', utcEveningBeforeMidnightVn)).toBe('2026-12-21');
    expect(getTenantTodayIso('UTC', utcEveningBeforeMidnightVn)).toBe('2026-12-20');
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
          role: 'SPECIALIST',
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
    expect(
      await screen.findByRole('dialog', { name: 'Chỉnh sửa giờ ca làm việc' })
    ).toBeInTheDocument();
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
              specialistSelectionMode: 'OPTIONAL',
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

  it('renders prerequisite links to services and staff when schedule matrix has zero active services and specialists', async () => {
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

  it('renders a direct link to staff in CreateShiftDrawer when the selected specialist has zero assigned active services', async () => {
    const user = userEvent.setup();
    const unassignedStaff = {
      success: true,
      data: {
        items: [
          {
            id: 'stf-unassigned',
            staffCode: 'STF-002',
            fullName: 'Bác sĩ Minh',
            role: 'SPECIALIST',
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
  });
});
