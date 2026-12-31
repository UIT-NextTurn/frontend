import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';

import {
  fetchAvailableSlots,
  fetchMonthSlotAvailability,
  fetchServicePointDirectory,
  holdBookingSlot,
} from '@/features/booking/booking-client';
import type { MonthSlotAvailability } from '@/features/booking/booking-client';
import type { ServicePointDirectoryData, TimeSlot } from '@/features/booking/booking.schema';

import { AppointmentApiError, rescheduleAppointment } from './appointment-api';
import type { AppointmentPublic } from './appointment.schema';
import { RescheduleSlotPicker } from './reschedule-slot-picker';

jest.mock('@/features/booking/booking-client', () => {
  const actual = jest.requireActual('@/features/booking/booking-client');
  return {
    ...actual,
    fetchServicePointDirectory: jest.fn(),
    fetchAvailableSlots: jest.fn(),
    fetchMonthSlotAvailability: jest.fn(),
    holdBookingSlot: jest.fn(),
  };
});

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    rescheduleAppointment: jest.fn(),
  };
});

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({
    open,
    purpose,
    onVerified,
  }: {
    open: boolean;
    purpose?: string;
    onVerified: (session: unknown) => void | Promise<void>;
  }) =>
    open ? (
      <div data-testid={`otp-sheet-${purpose ?? 'session'}`}>
        <button
          type="button"
          onClick={() => {
            void onVerified({
              tenantCode: 'pk-alpha',
              ledgerScope: 'scope-recipient',
              verifiedEmail: 'recipient@example.vn',
              source: 'otp',
              issuedAt: '2026-12-01T10:00:00.000Z',
              expiresAt: '2099-01-15T10:00:00.000Z',
            });
          }}
        >
          Xác nhận OTP người nhận
        </button>
      </div>
    ) : null,
}));

const mockFetchDirectory = jest.mocked(fetchServicePointDirectory);
const mockFetchSlots = jest.mocked(fetchAvailableSlots);
const mockFetchMonthAvailability = jest.mocked(fetchMonthSlotAvailability);
const mockHoldSlot = jest.mocked(holdBookingSlot);
const mockReschedule = jest.mocked(rescheduleAppointment);

function render(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return rtlRender(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

const baseDirectory: ServicePointDirectoryData = {
  servicePointSelectionMode: 'OPTIONAL',
  minLeadTimeHours: 0,
  maxAdvanceBookingDays: 7,
  cancellationDeadlineHours: 4,
  timeZone: 'UTC',
  windowDates: ['2099-01-12', '2099-01-13', '2099-01-14'],
  servicePoints: [
    {
      id: 'staff-lan',
      staffCode: 'SP-01',
      fullName: 'BS. Nguyễn Thị Lan',
      availableDates: ['2099-01-13'],
    },
    {
      id: 'staff-minh',
      staffCode: 'SP-02',
      fullName: 'BS. Trần Minh',
      availableDates: ['2099-01-12', '2099-01-13', '2099-01-14'],
    },
  ],
};

const slotsDay13: TimeSlot[] = [
  {
    id: 'slot-lan-0900',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2099-01-13',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    availableServicePointIds: ['staff-lan', 'staff-minh'],
  },
  {
    id: 'slot-minh-only',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2099-01-13',
    slotStart: '10:00:00',
    slotEnd: '10:30:00',
    capacityPerSlot: 1,
    bookedCount: 0,
    availableCount: 1,
    status: 'AVAILABLE',
    availableServicePointIds: ['staff-minh'],
  },
];

function buildAppointment(overrides: Partial<AppointmentPublic> = {}): AppointmentPublic {
  return {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2099-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    requestedProviderId: 'staff-lan',
    requestedProviderName: 'BS. Nguyễn Thị Lan',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
    ...overrides,
  };
}

describe('RescheduleSlotPicker', () => {
  beforeEach(() => {
    mockFetchDirectory.mockReset();
    mockFetchSlots.mockReset();
    mockFetchMonthAvailability.mockReset();
    mockHoldSlot.mockReset();
    mockReschedule.mockReset();
    mockFetchMonthAvailability.mockResolvedValue({
      month: '2099-01',
      checkedDates: baseDirectory.windowDates,
      availableDates: baseDirectory.windowDates,
    });
  });

  it('preserves appointed Service Point by default, shows no-hold notice, performs no hold, and requires two-tap confirmation', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory.mockResolvedValueOnce(baseDirectory);
    mockFetchSlots.mockResolvedValueOnce(slotsDay13);
    const updatedAppointment = buildAppointment({
      workDate: '2099-01-13',
      slotStart: '09:00',
      slotEnd: '09:30',
    });
    mockReschedule.mockResolvedValueOnce(updatedAppointment);

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        presentation="widget"
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    expect(
      await screen.findByText('Khung giờ mới chỉ được giữ sau khi bạn nhấn xác nhận đổi lịch.')
    ).toBeInTheDocument();

    // Only 2099-01-13 is enabled for BS. Nguyễn Thị Lan; 2099-01-12 & 2099-01-14 are disabled
    const day12Btn = await screen.findByRole('button', { name: /12\/01/ });
    const day13Btn = screen.getByRole('button', { name: /13\/01/ });
    const day14Btn = screen.getByRole('button', { name: /14\/01/ });
    await waitFor(() => {
      expect(day13Btn).toBeEnabled();
    });
    expect(day12Btn).toBeDisabled();
    expect(day14Btn).toBeDisabled();

    // Only slots containing staff-lan are shown (09:00 - 09:30 shown, 10:00 - 10:30 filtered out)
    const slot0900 = await screen.findByRole('button', { name: /09:00 - 09:30/ });
    expect(screen.queryByRole('button', { name: /10:00 - 10:30/ })).not.toBeInTheDocument();

    // Confirm button disabled before Tap 1
    const confirmButton = screen.getByRole('button', { name: 'Xác nhận đổi lịch' });
    expect(confirmButton).toBeDisabled();

    // Tap 1: selects candidate slot without calling reschedule or hold
    await user.click(slot0900);
    expect(mockHoldSlot).not.toHaveBeenCalled();
    expect(mockReschedule).not.toHaveBeenCalled();
    expect(confirmButton).toBeEnabled();

    // Tap 2: confirms reschedule preserving existing requestedProviderId (omits override keys)
    await user.click(confirmButton);
    await waitFor(() => {
      expect(mockReschedule).toHaveBeenCalledWith({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        newSlotId: 'slot-lan-0900',
      });
    });
    expect(mockHoldSlot).not.toHaveBeenCalled();
    expect(onRescheduled).toHaveBeenCalledWith(updatedAppointment);
  });

  it('requires explicit replacement or Để cơ sở sắp xếp when appointed Service Point has no eligible dates (never auto-substitutes)', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory.mockResolvedValueOnce({
      ...baseDirectory,
      servicePoints: [
        {
          id: 'staff-minh',
          staffCode: 'SP-02',
          fullName: 'BS. Trần Minh',
          availableDates: ['2099-01-13'],
        },
      ],
    });
    mockFetchSlots.mockResolvedValue(slotsDay13);
    mockReschedule.mockResolvedValueOnce(
      buildAppointment({
        workDate: '2099-01-13',
        slotStart: '10:00',
        slotEnd: '10:30',
        requestedProviderId: undefined,
        requestedProviderName: undefined,
      })
    );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    expect(
      await screen.findByText(/không có lịch trực phù hợp trong thời gian mở đặt/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText(/BS. Nguyễn Thị Lan/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Xác nhận đổi lịch' })).toBeDisabled();

    // Customer explicitly chooses Để cơ sở sắp xếp
    await user.click(screen.getByRole('radio', { name: /Để cơ sở sắp xếp/ }));

    const slot1000 = await screen.findByRole('button', { name: /10:00 - 10:30/ });
    await user.click(slot1000);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    await waitFor(() => {
      expect(mockReschedule).toHaveBeenCalledWith({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        newSlotId: 'slot-minh-only',
        clearRequestedProvider: true,
        requestedProviderId: null,
      });
    });
    expect(onRescheduled).toHaveBeenCalled();
  });

  it('refreshes slots on 409 APPT_002, preserves appointment & demands explicit choice on APPT_017, and formats APPT_007 dynamically', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory.mockResolvedValueOnce(baseDirectory);
    mockFetchSlots.mockResolvedValueOnce(slotsDay13).mockResolvedValueOnce([
      {
        ...slotsDay13[0],
        id: 'slot-lan-1100',
        slotStart: '11:00:00',
        slotEnd: '11:30:00',
      },
    ]);

    mockReschedule
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 409,
          errorCode: 'APPT_002',
          message: 'Khung giờ này vừa được giữ chỗ bởi khách khác.',
        })
      )
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 400,
          errorCode: 'APPT_017',
          message:
            'Điểm phục vụ bạn chọn hiện không khả dụng cho khung giờ này. Vui lòng chọn điểm phục vụ khác hoặc chọn Để cơ sở sắp xếp.',
        })
      )
      .mockResolvedValueOnce(
        buildAppointment({
          workDate: '2099-01-13',
          slotStart: '11:00',
          slotEnd: '11:30',
          requestedProviderId: 'staff-minh',
          requestedProviderName: 'BS. Trần Minh',
        })
      );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    const firstSlot = await screen.findByRole('button', { name: /09:00 - 09:30/ });
    await user.click(firstSlot);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    // 409 refreshes slots automatically
    expect(
      await screen.findByText('Khung giờ này vừa được giữ chỗ bởi khách khác.')
    ).toBeInTheDocument();
    const refreshedSlot = await screen.findByRole('button', { name: /11:00 - 11:30/ });
    expect(mockFetchSlots).toHaveBeenCalledTimes(2);

    // Select refreshed slot -> APPT_017
    await user.click(refreshedSlot);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    expect(await screen.findByText('Cần chọn lại điểm phục vụ')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận đổi lịch' })).toBeDisabled();

    // Explicitly pick replacement BS. Trần Minh
    await user.click(screen.getByRole('button', { name: 'BS. Trần Minh' }));
    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận đổi lịch' });
    expect(confirmBtn).toBeEnabled();
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(mockReschedule).toHaveBeenLastCalledWith({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        newSlotId: 'slot-lan-1100',
        requestedProviderId: 'staff-minh',
      });
    });
    expect(onRescheduled).toHaveBeenCalled();
  });

  it('triggers delegated_manage OTP on 401 and displays dynamic cancellationDeadlineHours on APPT_007', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory.mockResolvedValueOnce(baseDirectory);
    mockFetchSlots.mockResolvedValueOnce(slotsDay13);
    mockReschedule
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 401,
          errorCode: 'SYS_001',
          message: 'Cần xác minh từ người nhận.',
          requiresVerification: true,
          verificationPurpose: 'delegated_manage',
        })
      )
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 400,
          errorCode: 'APPT_007',
          message: 'Đã quá thời hạn.',
        })
      );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    const slot = await screen.findByRole('button', { name: /09:00 - 09:30/ });
    await user.click(slot);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    expect(await screen.findByTestId('otp-sheet-delegated_manage')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Xác nhận OTP người nhận' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('4 giờ');
    expect(alert.textContent).not.toContain('APPT_007');
  });

  it('retries directory and slot loading on failure and supports explicit Để cơ sở sắp xếp on APPT_017', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(baseDirectory);
    mockFetchSlots.mockRejectedValueOnce(new Error('slots-down')).mockResolvedValueOnce(slotsDay13);
    mockReschedule
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 400,
          errorCode: 'APPT_017',
          message: 'Điểm phục vụ không khả dụng.',
        })
      )
      .mockResolvedValueOnce(
        buildAppointment({
          workDate: '2099-01-13',
          slotStart: '09:00',
          slotEnd: '09:30',
          requestedProviderId: undefined,
          requestedProviderName: undefined,
        })
      );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    expect(await screen.findByText('Không thể tải lịch phục vụ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Không thể tải khung giờ')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    const slot = await screen.findByRole('button', { name: /09:00 - 09:30/ });
    await user.click(slot);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    expect(await screen.findByText('Cần chọn lại điểm phục vụ')).toBeInTheDocument();
    const pooledButtons = screen.getAllByRole('button', { name: 'Để cơ sở sắp xếp' });
    await user.click(pooledButtons[pooledButtons.length - 1]!);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    await waitFor(() => {
      expect(mockReschedule).toHaveBeenLastCalledWith({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        newSlotId: 'slot-lan-0900',
        clearRequestedProvider: true,
        requestedProviderId: null,
      });
    });
    expect(onRescheduled).toHaveBeenCalled();
  });

  it('omits APPT_017 replacement service points when availableServicePointIds is undefined', async () => {
    const user = userEvent.setup();
    mockFetchDirectory.mockResolvedValue(baseDirectory);
    mockFetchSlots.mockResolvedValue([
      {
        id: 'slot-pooled-0900',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: '2099-01-13',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        capacityPerSlot: 2,
        bookedCount: 1,
        availableCount: 1,
        status: 'AVAILABLE',
      },
    ]);
    mockReschedule.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 400,
        errorCode: 'APPT_017',
        message: 'Điểm phục vụ không khả dụng.',
      })
    );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment({
          requestedProviderId: undefined,
          requestedProviderName: undefined,
        })}
        onClose={jest.fn()}
        onRescheduled={jest.fn()}
      />
    );

    const slot = await screen.findByRole('button', { name: /09:00 - 09:30/ });
    await user.click(slot);
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cần chọn lại điểm phục vụ');
    expect(
      within(alert).queryByRole('button', { name: 'BS. Nguyễn Thị Lan' })
    ).not.toBeInTheDocument();
    expect(
      within(alert).queryByRole('button', { name: 'BS. Trần Văn Minh' })
    ).not.toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Để cơ sở sắp xếp' })).toBeInTheDocument();
  });

  it('prefetches availability per visible month across maxAdvanceBookingDays, disables no-slot dates for the preserved Service Point, and blocks selecting them', async () => {
    const user = userEvent.setup();
    mockFetchDirectory.mockResolvedValueOnce({
      ...baseDirectory,
      maxAdvanceBookingDays: 4,
      windowDates: ['2099-01-30', '2099-01-31', '2099-02-01', '2099-02-02'],
      servicePoints: [
        {
          id: 'staff-lan',
          staffCode: 'SP-01',
          fullName: 'BS. Nguyễn Thị Lan',
          availableDates: ['2099-01-30', '2099-01-31', '2099-02-01', '2099-02-02'],
        },
      ],
    });
    mockFetchMonthAvailability.mockImplementation(
      async (requestTenantSlug, requestServiceId, month) => {
        if (requestTenantSlug !== 'pk-alpha' || requestServiceId !== 'svc-1') {
          throw new Error('Unexpected month availability request.');
        }
        return month === '2099-01'
          ? {
              month: '2099-01',
              checkedDates: ['2099-01-30', '2099-01-31'],
              availableDates: ['2099-01-31'],
            }
          : {
              month: '2099-02',
              checkedDates: ['2099-02-01', '2099-02-02'],
              availableDates: ['2099-02-02'],
            };
      }
    );
    mockFetchSlots.mockResolvedValue([]);

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment({ workDate: '2099-01-31' })}
        onClose={jest.fn()}
        onRescheduled={jest.fn()}
      />
    );

    expect(await screen.findByText('Tháng 1/2099')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        '2099-01',
        expect.any(AbortSignal)
      );
    });

    const jan30 = await screen.findByRole('button', { name: /30\/01/ });
    const jan31 = screen.getByRole('button', { name: /31\/01/ });
    await waitFor(() => {
      expect(jan31).toBeEnabled();
    });
    expect(jan30).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tháng trước' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );

    await user.click(jan30);
    expect(mockFetchSlots).not.toHaveBeenCalledWith('pk-alpha', 'svc-1', '2099-01-30');

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 2/2099')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        '2099-02',
        expect.any(AbortSignal)
      );
    });

    const feb1 = screen.getByRole('button', { name: /01\/02/ });
    const feb2 = screen.getByRole('button', { name: /02\/02/ });
    await waitFor(() => {
      expect(feb2).toBeEnabled();
    });
    expect(feb1).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tháng sau' })).toHaveAttribute(
      'aria-disabled',
      'true'
    );

    await user.click(feb1);
    expect(mockFetchSlots).not.toHaveBeenCalledWith('pk-alpha', 'svc-1', '2099-02-01');

    await user.click(feb2);
    await waitFor(() => {
      expect(mockFetchSlots).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        '2099-02-02',
        expect.any(AbortSignal)
      );
    });
  });

  it('resets the visible calendar month when switching Service Point after browsing to a later month', async () => {
    const user = userEvent.setup();
    mockFetchDirectory.mockResolvedValueOnce({
      ...baseDirectory,
      maxAdvanceBookingDays: 10,
      windowDates: ['2099-01-30', '2099-01-31', '2099-02-01', '2099-02-02'],
      servicePoints: [
        {
          id: 'staff-lan',
          staffCode: 'SP-01',
          fullName: 'BS. Nguyễn Thị Lan',
          availableDates: ['2099-01-30', '2099-01-31'],
        },
        {
          id: 'staff-minh',
          staffCode: 'SP-02',
          fullName: 'BS. Trần Minh',
          availableDates: ['2099-01-31', '2099-02-01', '2099-02-02'],
        },
      ],
    });
    mockFetchMonthAvailability.mockImplementation(async (tenantSlug, serviceId, month) => {
      void tenantSlug;
      void serviceId;
      if (month === '2099-01') {
        return {
          month,
          checkedDates: ['2099-01-30', '2099-01-31'],
          availableDates: ['2099-01-30', '2099-01-31'],
        };
      }
      return {
        month,
        checkedDates: ['2099-02-01', '2099-02-02'],
        availableDates: ['2099-02-01', '2099-02-02'],
      };
    });
    mockFetchSlots.mockResolvedValue([]);

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment({ workDate: '2099-01-30' })}
        onClose={jest.fn()}
        onRescheduled={jest.fn()}
      />
    );

    expect(await screen.findByText('Tháng 1/2099')).toBeInTheDocument();

    // Browse to later month (2099-02)
    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 2/2099')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        '2099-02',
        expect.any(AbortSignal)
      );
    });

    // Switch Service Point to Để cơ sở sắp xếp -> resets visible month to 2099-01
    await user.click(screen.getByRole('radio', { name: /Để cơ sở sắp xếp/ }));

    expect(await screen.findByText('Tháng 1/2099')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /30\/01/ })).toBeEnabled();
    });
    expect(screen.getByRole('button', { name: /31\/01/ })).toBeEnabled();
    expect(screen.queryByText(/Chưa có khung giờ trống trong tháng này/i)).not.toBeInTheDocument();
  });

  it('keeps the calendar visible with progressive availability fill instead of blocking behind an empty spinner', async () => {
    let resolveAvailability: (value: MonthSlotAvailability) => void = () => undefined;
    const pendingAvailability = new Promise<MonthSlotAvailability>((resolve) => {
      resolveAvailability = resolve;
    });
    mockFetchDirectory.mockResolvedValueOnce(baseDirectory);
    mockFetchMonthAvailability.mockImplementationOnce(() => pendingAvailability);
    mockFetchSlots.mockResolvedValue([]);

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment({
          requestedProviderId: 'staff-minh',
          requestedProviderName: 'BS. Trần Minh',
          workDate: '2099-01-12',
        })}
        onClose={jest.fn()}
        onRescheduled={jest.fn()}
      />
    );

    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        '2099-01',
        expect.any(AbortSignal)
      );
    });

    expect(screen.getByText('Tháng 1/2099')).toBeInTheDocument();
    expect(screen.getByText('Đang kiểm tra ngày còn khung giờ trống...')).toBeInTheDocument();
    expect(screen.queryByText('Đang tải lịch phục vụ...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /12\/01/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /13\/01/ })).toBeDisabled();
    expect(
      screen.queryByText(/chưa có lịch trực phù hợp trong khoảng thời gian mở đặt/i)
    ).not.toBeInTheDocument();

    resolveAvailability({
      month: '2099-01',
      checkedDates: ['2099-01-12', '2099-01-13', '2099-01-14'],
      availableDates: ['2099-01-13'],
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /13\/01/ })).toBeEnabled();
    });
    expect(screen.queryByText('Đang kiểm tra ngày còn khung giờ trống...')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /12\/01/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /14\/01/ })).toBeDisabled();
  });

  it('clears the selected slot and refetches Time Slots on 404 CAL_013', async () => {
    const user = userEvent.setup();
    const onRescheduled = jest.fn();
    mockFetchDirectory.mockResolvedValueOnce(baseDirectory);
    mockFetchSlots.mockResolvedValueOnce(slotsDay13).mockResolvedValueOnce([
      {
        ...slotsDay13[0],
        id: 'slot-lan-1100',
        slotStart: '11:00:00',
        slotEnd: '11:30:00',
      },
    ]);
    mockReschedule.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 404,
        errorCode: 'CAL_013',
        message: 'Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.',
      })
    );

    render(
      <RescheduleSlotPicker
        open
        tenantSlug="pk-alpha"
        appointment={buildAppointment()}
        onClose={jest.fn()}
        onRescheduled={onRescheduled}
      />
    );

    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/ }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận đổi lịch' }));

    expect(
      await screen.findByText('Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.')
    ).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /11:00 - 11:30/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /09:00 - 09:30/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xác nhận đổi lịch' })).toBeDisabled();
    expect(mockFetchSlots).toHaveBeenCalledTimes(2);
    expect(onRescheduled).not.toHaveBeenCalled();
  });

  it('passes directory.timeZone to filterEligibleTimeSlots and TimeSlotGrid for fallback slots without slotStartAt', async () => {
    // Freeze clock at 2026-12-12T16:00:00Z (08:00 America/Los_Angeles).
    // With minLeadTimeHours=2 and a 10:00 local slot lacking slotStartAt:
    // - In America/Los_Angeles, 10:00 PST = 18:00Z (2h away -> enabled).
    // - Without passing timeZone (UTC fallback), 10:00 UTC would be in the past and disabled.
    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-12T16:00:00Z'));
    jest.useFakeTimers({
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'queueMicrotask',
        'performance',
        'requestAnimationFrame',
        'cancelAnimationFrame',
      ],
      now: new Date('2026-12-12T16:00:00.000Z'),
    });
    try {
      mockFetchDirectory.mockResolvedValueOnce({
        ...baseDirectory,
        minLeadTimeHours: 2,
        timeZone: 'America/Los_Angeles',
        windowDates: ['2026-12-12', '2026-12-13'],
        servicePoints: [
          {
            id: 'staff-lan',
            staffCode: 'SP-01',
            fullName: 'BS. Nguyễn Thị Lan',
            availableDates: ['2026-12-12'],
          },
        ],
      });
      mockFetchMonthAvailability.mockResolvedValueOnce({
        month: '2026-12',
        checkedDates: ['2026-12-12', '2026-12-13'],
        availableDates: ['2026-12-12'],
      });
      mockFetchSlots.mockResolvedValueOnce([
        {
          id: 'slot-la-1000',
          serviceId: 'svc-1',
          serviceName: 'Khám tổng quát',
          workDate: '2026-12-12',
          slotStart: '10:00:00',
          slotEnd: '10:30:00',
          capacityPerSlot: 2,
          bookedCount: 0,
          availableCount: 2,
          status: 'AVAILABLE',
          availableServicePointIds: ['staff-lan'],
        },
      ]);

      render(
        <RescheduleSlotPicker
          open
          tenantSlug="pk-la"
          appointment={buildAppointment({ workDate: '2026-12-12' })}
          onClose={jest.fn()}
          onRescheduled={jest.fn()}
        />
      );

      const slotBtn = await screen.findByRole('button', { name: /10:00 - 10:30/ });
      expect(slotBtn).toBeEnabled();
    } finally {
      jest.useRealTimers();
      dateNowSpy.mockRestore();
    }
  });
});
