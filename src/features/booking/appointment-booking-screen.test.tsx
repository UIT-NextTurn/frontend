import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { inspectCustomerSession } from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import { fetchPublicServices } from '@/features/discovery/discovery-api';
import { CUSTOMER_LEDGER_STORAGE_KEY, readLedgerEntries } from '@/lib/ledger/customer-ledger';

import { AppointmentBookingScreen } from './appointment-booking-screen';
import {
  BookingApiError,
  createBookingAppointment,
  fetchAvailableSlots,
  fetchMonthSlotAvailability,
  fetchServicePointDirectory,
  holdBookingSlot,
  releaseBookingSlot,
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from './booking-client';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock('@/features/discovery/discovery-api', () => ({
  fetchPublicServices: jest.fn(),
  resolveDiscoveryErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : 'Lỗi tải dữ liệu',
}));

jest.mock('@/features/customer-auth/customer-otp-client', () => {
  const actual = jest.requireActual('@/features/customer-auth/customer-otp-client');
  return {
    ...actual,
    inspectCustomerSession: jest.fn(),
    sendCustomerOtp: jest.fn(),
    verifyCustomerOtp: jest.fn(),
  };
});

jest.mock('./booking-client', () => {
  const actual = jest.requireActual('./booking-client');
  return {
    ...actual,
    fetchServicePointDirectory: jest.fn(),
    fetchMonthSlotAvailability: jest.fn(),
    fetchAvailableSlots: jest.fn(),
    holdBookingSlot: jest.fn(),
    releaseBookingSlot: jest.fn(),
    createBookingAppointment: jest.fn(),
    sendDelegatedBookingOtp: jest.fn(),
    verifyDelegatedBookingOtp: jest.fn(),
  };
});

const mockFetchServices = jest.mocked(fetchPublicServices);
const mockInspectSession = jest.mocked(inspectCustomerSession);
const mockFetchDirectory = jest.mocked(fetchServicePointDirectory);
const mockFetchMonthAvailability = jest.mocked(fetchMonthSlotAvailability);
const mockFetchSlots = jest.mocked(fetchAvailableSlots);
const mockHoldSlot = jest.mocked(holdBookingSlot);
const mockReleaseSlot = jest.mocked(releaseBookingSlot);
const mockCreateAppointment = jest.mocked(createBookingAppointment);
const mockSendDelegatedOtp = jest.mocked(sendDelegatedBookingOtp);
const mockVerifyDelegatedOtp = jest.mocked(verifyDelegatedBookingOtp);

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const sampleServices = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-001',
    serviceName: 'Khám tổng quát',
    standardDuration: 30,
    price: 200000,
    status: 'ACTIVE' as const,
  },
  {
    id: 'svc-2',
    serviceCode: 'SVC-002',
    serviceName: 'Xét nghiệm máu',
    standardDuration: 15,
    price: 120000,
    status: 'ACTIVE' as const,
  },
];

const optionalDirectory = {
  servicePointSelectionMode: 'OPTIONAL' as const,
  minLeadTimeHours: 0,
  maxAdvanceBookingDays: 2,
  cancellationDeadlineHours: 12,
  timeZone: 'UTC',
  windowDates: ['2026-12-12', '2026-12-13', '2026-12-14'],
  servicePoints: [
    {
      id: 'sp-1',
      staffCode: 'STF-01',
      fullName: 'Bác sĩ Lan',
      availableDates: ['2026-12-12', '2026-12-14'],
    },
    {
      id: 'sp-2',
      staffCode: 'STF-02',
      fullName: 'Bác sĩ Minh',
      availableDates: ['2026-12-13'],
    },
  ],
};

const sampleSlots = [
  {
    id: 'slot-1',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    availableServicePointIds: ['sp-1'],
  },
  {
    id: 'slot-2',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '10:00:00',
    slotEnd: '10:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 1,
    status: 'AVAILABLE',
    availableServicePointIds: ['sp-2'],
  },
];

const authenticatedSession: CustomerSessionPublic = {
  tenantCode: 'pk-alpha',
  ledgerScope: 'scope-alpha-1',
  verifiedEmail: 'an@example.vn',
  claimedPhone: '0901234567',
  source: 'otp',
  issuedAt: '2026-12-11T08:00:00.000Z',
  expiresAt: '2027-01-15T08:00:00.000Z',
};

describe('AppointmentBookingScreen', () => {
  beforeEach(() => {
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
      now: new Date('2026-12-12T07:00:00.000Z'),
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
    mockPush.mockReset();
    mockFetchServices.mockReset();
    mockFetchDirectory.mockReset();
    mockFetchMonthAvailability.mockReset();
    mockFetchSlots.mockReset();
    mockInspectSession.mockReset();
    mockHoldSlot.mockReset();
    mockReleaseSlot.mockReset();
    mockCreateAppointment.mockReset();
    mockFetchServices.mockResolvedValue(sampleServices);
    mockFetchDirectory.mockResolvedValue(optionalDirectory);
    mockFetchMonthAvailability.mockImplementation(async (slug, serviceId, month) => {
      void slug;
      void serviceId;
      return {
        month,
        checkedDates: optionalDirectory.windowDates,
        availableDates: optionalDirectory.windowDates,
      };
    });
    mockFetchSlots.mockResolvedValue(sampleSlots);
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: authenticatedSession,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('places Điểm phục vụ before date, disables unavailable dates for explicit Service Point, and clears date/slot on change', async () => {
    const user = userEvent.setup();
    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    const pooledRadio = await screen.findByRole('radio', { name: /Để cơ sở sắp xếp/i });
    expect(pooledRadio).toBeChecked();

    const lanRadio = screen.getByRole('radio', { name: /Bác sĩ Lan/i });
    const date12 = screen.getByRole('button', { name: /2026-12-12/ });
    expect(
      lanRadio.compareDocumentPosition(date12) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    await user.click(lanRadio);
    expect(screen.getByRole('button', { name: /2026-12-13/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /2026-12-12/ }));

    // Step 2: Đặt cho người khác sits before slot grid; only Bác sĩ Lan slot is visible
    const delegatedToggle = await screen.findByRole('switch', { name: /Đặt cho người khác/i });
    const slot0900 = await screen.findByRole('button', { name: /09:00 - 09:30/i });
    expect(
      delegatedToggle.compareDocumentPosition(slot0900) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /10:00 - 10:30/i })).not.toBeInTheDocument();

    // Returning to Step 1 and switching Service Point clears dependent date and returns to Step 1 cleanly
    await user.click(screen.getByRole('button', { name: /Thay đổi/i }));
    await user.click(screen.getByRole('radio', { name: /Bác sĩ Minh/i }));
    expect(screen.getByRole('button', { name: /2026-12-13/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2026-12-13/ })).not.toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('opens EmailOtpSheet BEFORE POST .../hold when unauthenticated, and holds immediately after OTP verify', async () => {
    const user = userEvent.setup();
    const { sendCustomerOtp, verifyCustomerOtp } = jest.requireMock(
      '@/features/customer-auth/customer-otp-client'
    ) as {
      sendCustomerOtp: jest.Mock;
      verifyCustomerOtp: jest.Mock;
    };
    sendCustomerOtp.mockResolvedValue({
      email: 'new@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    verifyCustomerOtp.mockResolvedValue({
      ...authenticatedSession,
      verifiedEmail: 'new@example.vn',
      claimedPhone: undefined,
    });

    mockInspectSession.mockResolvedValue({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });
    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(mockHoldSlot).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email nhận mã'), 'new@example.vn');
    await user.click(screen.getByRole('button', { name: /Gửi mã xác minh/i }));
    await user.type(await screen.findByLabelText(/Mã xác minh/i), '123456');
    await user.click(screen.getByRole('button', { name: 'Xác nhận mã' }));

    await waitFor(() => {
      expect(mockHoldSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1');
    });
    expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument();
  });

  it('acquires Slot Holding immediately for valid self-booking session, writes 8-field nt.ledger.v1, and invokes onBookingCompleted', async () => {
    const user = userEvent.setup();
    const onBookingCompleted = jest.fn();

    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockResolvedValue({
      appointment: {
        appointmentCode: 'APT-20261212-0001',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        serviceId: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        slotId: 'slot-1',
        workDate: '2026-12-12',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Nguyễn Văn An',
        customerPhoneMasked: '090****567',
        requestedProviderId: null,
        requestedProviderCode: null,
        requestedProviderName: null,
        status: 'CONFIRMED',
        canModify: true,
        createdAt: '2026-12-11T10:00:00.000Z',
        bookedFor: 'self',
      },
      session: authenticatedSession,
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
        presentation="widget"
        onBookingCompleted={onBookingCompleted}
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(mockHoldSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(mockCreateAppointment).toHaveBeenCalledWith('pk-alpha', {
        slotId: 'slot-1',
        holdingToken: 'hold-tok-1',
        customerName: 'Nguyễn Văn An',
        customerPhone: '0901234567',
        customerEmail: 'an@example.vn',
        notes: undefined,
      });
    });

    expect(onBookingCompleted).toHaveBeenCalledWith(
      expect.objectContaining({
        ledgerScope: 'scope-alpha-1',
        ledgerEntry: expect.objectContaining({
          appointmentCode: 'APT-20261212-0001',
          bookedFor: 'self',
        }),
      })
    );

    const rawLedger = window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY);
    expect(rawLedger).toContain('APT-20261212-0001');
  });

  it('recovers from 409 APPT_002 conflict with one-tap alternatives and preserves explicit selection on APPT_017', async () => {
    const user = userEvent.setup();

    mockHoldSlot
      .mockRejectedValueOnce(
        new BookingApiError({
          status: 409,
          errorCode: 'APPT_002',
          message:
            'Khung giờ này vừa được giữ chỗ bởi khách khác. Chọn khung giờ liền kề bên dưới.',
        })
      )
      .mockResolvedValueOnce({
        slotId: 'slot-2',
        holdingToken: 'hold-tok-2',
        holdingExpiresAt: '2027-12-12 09:20:00',
        status: 'HOLDING',
      });

    mockCreateAppointment.mockRejectedValueOnce(
      new BookingApiError({
        status: 400,
        errorCode: 'APPT_017',
        message:
          'Điểm phục vụ bạn chọn hiện không khả dụng cho khung giờ này. Vui lòng chọn điểm phục vụ khác hoặc chọn Để cơ sở sắp xếp.',
      })
    );

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    const conflictAlert = await screen.findByRole('alert');
    expect(conflictAlert).toHaveTextContent('giữ chỗ bởi khách khác');
    const altBtn = within(conflictAlert).getByRole('button', { name: /10:00 - 10:30/i });
    await user.click(altBtn);

    expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Cần chọn lại điểm phục vụ');
    // Slot Holding remains active during APPT_017 recovery
    expect(screen.getByRole('timer')).toBeInTheDocument();
    expect(screen.getByText(/Giữ chỗ còn/i)).toBeInTheDocument();
    expect(screen.getByLabelText('Họ và tên')).toHaveValue('Nguyễn Văn An');

    // Explicit switch to Để cơ sở sắp xếp clears recovery alert so user can retry explicitly
    await user.click(screen.getByRole('button', { name: 'Để cơ sở sắp xếp' }));
    expect(screen.getByText(/Điểm phục vụ đã chọn:/i).parentElement).toHaveTextContent(
      'Để cơ sở sắp xếp'
    );
  });

  it('releases holding on Hủy giữ chỗ and recovers on hold expiry preserving form draft', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T08:00:00.000Z'));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    mockHoldSlot
      .mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-1',
        holdingExpiresAt: '2026-12-12 08:05:00',
        status: 'HOLDING',
      })
      .mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-2',
        holdingExpiresAt: '2026-12-12 08:00:05',
        status: 'HOLDING',
      });
    mockReleaseSlot.mockResolvedValue(undefined);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    await user.type(await screen.findByLabelText('Họ và tên'), 'Trần Bình');
    await user.click(screen.getByRole('button', { name: 'Hủy giữ chỗ' }));

    await waitFor(() => {
      expect(mockReleaseSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1', 'hold-tok-1');
    });

    // Re-hold with 5s TTL and let it expire
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    expect(await screen.findByLabelText('Họ và tên')).toHaveValue('Trần Bình');

    act(() => {
      jest.advanceTimersByTime(5_000);
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Thời gian giữ chỗ đã hết hạn');
    expect(await screen.findByRole('button', { name: /09:00 - 09:30/i })).toBeInTheDocument();
  });

  it('shows Vietnamese empty state on APPT_009 without error box', async () => {
    const user = userEvent.setup();
    mockFetchSlots.mockRejectedValueOnce(
      new BookingApiError({
        status: 404,
        errorCode: 'APPT_009',
        message:
          'Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn. Vui lòng chọn ngày khác.',
      })
    );

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    expect(
      await screen.findByText(
        'Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn. Vui lòng chọn ngày khác.'
      )
    ).toBeInTheDocument();
  });

  it('supports choosing a service without initialServiceId, hiding picker on NONE, delegated OTP gate, and default router navigation', async () => {
    const user = userEvent.setup();
    mockFetchDirectory.mockResolvedValue({
      ...optionalDirectory,
      servicePointSelectionMode: 'NONE',
      servicePoints: [],
    });
    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockResolvedValue({
      appointment: {
        appointmentCode: 'APT-20261212-0009',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        serviceId: 'svc-2',
        serviceCode: 'SVC-002',
        serviceName: 'Xét nghiệm máu',
        slotId: 'slot-1',
        workDate: '2026-12-12',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Nguyễn Văn An',
        customerPhoneMasked: '090****567',
        status: 'CONFIRMED',
        canModify: true,
        createdAt: '2026-12-11T10:00:00.000Z',
        bookedFor: 'self',
      },
      session: authenticatedSession,
    });

    renderWithQuery(
      <AppointmentBookingScreen tenantSlug="pk-alpha" tenantName="Phòng khám Alpha" />
    );

    await user.click(await screen.findByRole('radio', { name: /Xét nghiệm máu/i }));
    expect(screen.queryByRole('heading', { name: 'Điểm phục vụ' })).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));

    // Toggle Đặt cho người khác ON: even with authenticated session, EmailOtpSheet opens before hold
    const delegatedSwitch = await screen.findByRole('switch', { name: /Đặt cho người khác/i });
    await user.click(delegatedSwitch);
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(mockHoldSlot).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Xác minh email người nhận');
    await user.click(screen.getByRole('button', { name: 'Đóng' }));

    // Toggle back to self-booking -> holds immediately and redirects via router.push on submit
    await user.click(delegatedSwitch);
    await user.click(screen.getByRole('button', { name: /09:00 - 09:30/i }));

    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/pk-alpha/appointments/APT-20261212-0009');
    });
    expect(window.sessionStorage.getItem('nt.booking.banner.APT-20261212-0009')).toContain(
      'APT-20261212-0009'
    );
  });

  it('surfaces and retries services, directory, and non-APPT_009 slot errors', async () => {
    const user = userEvent.setup();
    mockFetchServices
      .mockRejectedValueOnce(new Error('Dịch vụ tạm ngưng'))
      .mockResolvedValueOnce(sampleServices);
    mockFetchDirectory
      .mockRejectedValueOnce(
        new BookingApiError({
          status: 503,
          errorCode: 'SYS_001',
          message: 'Không tải được lịch phục vụ.',
        })
      )
      .mockResolvedValueOnce(optionalDirectory);
    mockFetchSlots
      .mockRejectedValueOnce(
        new BookingApiError({
          status: 503,
          errorCode: 'SYS_001',
          message: 'Không tải được khung giờ.',
        })
      )
      .mockResolvedValueOnce(sampleSlots);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    expect(await screen.findByText('Dịch vụ tạm ngưng')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Không tải được lịch phục vụ.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    expect(await screen.findByText('Không tải được khung giờ.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByRole('button', { name: /09:00 - 09:30/i })).toBeInTheDocument();
  });

  it('completes delegated booking from Step 2 toggle, rejects active session email, and excludes appointment from initiating ledgerScope', async () => {
    const user = userEvent.setup();
    const recipientSession: CustomerSessionPublic = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'scope-recipient-2',
      verifiedEmail: 'ban@example.vn',
      source: 'otp',
      issuedAt: '2026-12-12T08:00:00.000Z',
      expiresAt: '2026-12-12T08:15:00.000Z',
    };

    mockFetchServices.mockResolvedValue(sampleServices);
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: authenticatedSession,
    });
    mockFetchDirectory.mockResolvedValue(optionalDirectory);
    mockFetchSlots.mockResolvedValue(sampleSlots);
    mockSendDelegatedOtp.mockResolvedValue({
      email: 'ban@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    mockVerifyDelegatedOtp.mockResolvedValue(recipientSession);
    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-delegated',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockResolvedValue({
      appointment: {
        appointmentCode: 'APT-20261212-0077',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        serviceId: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        slotId: 'slot-1',
        workDate: '2026-12-12',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Trần Thị Bình',
        customerPhoneMasked: '091****678',
        status: 'CONFIRMED',
        canModify: true,
        createdAt: '2026-12-12T08:05:00.000Z',
        bookedFor: 'other',
      },
      session: recipientSession,
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));

    const delegatedSwitch = await screen.findByRole('switch', { name: /Đặt cho người khác/i });
    await user.click(delegatedSwitch);
    expect(
      screen.getByText(/Nếu người nhận không có email, tính năng đặt cho người khác chưa khả dụng/i)
    ).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    expect(mockHoldSlot).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog');
    await user.type(
      within(dialog).getByLabelText('Email nhận mã'),
      authenticatedSession.verifiedEmail
    );
    await user.click(within(dialog).getByRole('button', { name: 'Gửi mã xác minh' }));
    expect(
      await within(dialog).findByText('Email người nhận phải khác email phiên hiện tại.')
    ).toBeInTheDocument();
    expect(mockSendDelegatedOtp).not.toHaveBeenCalled();

    await user.clear(within(dialog).getByLabelText('Email nhận mã'));
    await user.type(within(dialog).getByLabelText('Email nhận mã'), 'ban@example.vn');
    await user.click(within(dialog).getByRole('button', { name: 'Gửi mã xác minh' }));

    await waitFor(() => {
      expect(mockSendDelegatedOtp).toHaveBeenCalledWith({
        tenantCode: 'pk-alpha',
        email: 'ban@example.vn',
      });
    });

    await user.type(within(dialog).getByLabelText('Mã xác minh (6 chữ số)'), '123456');
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận mã' }));

    await waitFor(() => {
      expect(mockVerifyDelegatedOtp).toHaveBeenCalledWith({
        tenantCode: 'pk-alpha',
        email: 'ban@example.vn',
        otp: '123456',
      });
      expect(mockHoldSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1', {
        bookingMode: 'delegated',
      });
    });

    const emailInput = await screen.findByLabelText('Email xác nhận');
    expect(emailInput).toHaveValue('ban@example.vn');
    expect(emailInput).toHaveAttribute('readonly');

    await user.type(screen.getByLabelText('Họ và tên'), 'Trần Thị Bình');
    await user.type(screen.getByLabelText('Số điện thoại liên hệ'), '0912345678');
    await user.type(screen.getByLabelText('Nhập lại số điện thoại'), '0912345678');
    await user.click(
      screen.getByLabelText('Tôi xác nhận số điện thoại này dùng để liên hệ và tra cứu lịch hẹn.')
    );
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(mockCreateAppointment).toHaveBeenCalledWith(
        'pk-alpha',
        expect.objectContaining({
          slotId: 'slot-1',
          holdingToken: 'hold-tok-delegated',
          customerName: 'Trần Thị Bình',
          customerPhone: '0912345678',
          customerEmail: 'ban@example.vn',
          bookingMode: 'delegated',
        })
      );
    });

    expect(readLedgerEntries(authenticatedSession.ledgerScope)).toHaveLength(0);
    const recipientEntries = readLedgerEntries(recipientSession.ledgerScope);
    expect(recipientEntries).toHaveLength(1);
    expect(recipientEntries[0]?.bookedFor).toBe('other');
  });

  it('supports switching to delegated booking via the Step 3 fallback switch without releasing the active hold', async () => {
    const user = userEvent.setup();
    const recipientSession: CustomerSessionPublic = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'scope-recipient-3',
      verifiedEmail: 'nguoinhan@example.vn',
      source: 'otp',
      issuedAt: '2026-12-12T08:00:00.000Z',
      expiresAt: '2026-12-12T08:15:00.000Z',
    };

    mockFetchServices.mockResolvedValue(sampleServices);
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: authenticatedSession,
    });
    mockFetchDirectory.mockResolvedValue(optionalDirectory);
    mockFetchSlots.mockResolvedValue(sampleSlots);
    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-self',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockSendDelegatedOtp.mockResolvedValue({
      email: 'nguoinhan@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    mockVerifyDelegatedOtp.mockResolvedValue(recipientSession);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(await screen.findByLabelText('Email xác nhận')).toHaveValue('an@example.vn');
    const step3Switch = screen.getByRole('switch', { name: /Đặt cho người khác/i });
    await user.click(step3Switch);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Xác minh email người nhận');
    expect(mockReleaseSlot).not.toHaveBeenCalled();

    await user.type(within(dialog).getByLabelText('Email nhận mã'), 'nguoinhan@example.vn');
    await user.click(within(dialog).getByRole('button', { name: 'Gửi mã xác minh' }));
    await user.type(await within(dialog).findByLabelText('Mã xác minh (6 chữ số)'), '654321');
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận mã' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Email xác nhận')).toHaveValue('nguoinhan@example.vn');
    });
    expect(screen.getByLabelText('Nhập lại số điện thoại')).toBeInTheDocument();
  });

  it('omits APPT_017 replacement service points when availableServicePointIds is undefined', async () => {
    const user = userEvent.setup();
    mockFetchSlots.mockResolvedValue([
      {
        id: 'slot-pooled-only',
        serviceId: 'svc-1',
        serviceName: 'Khám tổng quát',
        workDate: '2026-12-12',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        capacityPerSlot: 2,
        bookedCount: 0,
        availableCount: 2,
        status: 'AVAILABLE',
      },
    ]);
    mockHoldSlot.mockResolvedValueOnce({
      slotId: 'slot-pooled-only',
      holdingToken: 'hold-tok-pooled',
      holdingExpiresAt: '2027-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockRejectedValueOnce(
      new BookingApiError({
        status: 400,
        errorCode: 'APPT_017',
        message: 'Điểm phục vụ không khả dụng.',
      })
    );

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Cần chọn lại điểm phục vụ');
    expect(within(alert).queryByRole('button', { name: 'Bác sĩ Minh' })).not.toBeInTheDocument();
    expect(within(alert).queryByRole('button', { name: 'Bác sĩ Lan' })).not.toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Để cơ sở sắp xếp' })).toBeInTheDocument();
  });

  it('prefetches visible month slot availability and disables unavailable dates', async () => {
    mockFetchMonthAvailability.mockResolvedValueOnce({
      month: '2026-12',
      checkedDates: ['2026-12-12', '2026-12-13', '2026-12-14'],
      availableDates: ['2026-12-13'],
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith('pk-alpha', 'svc-1', '2026-12');
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /2026-12-12/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /2026-12-13/ })).toBeEnabled();
      expect(screen.getByRole('button', { name: /2026-12-14/ })).toBeDisabled();
    });
  });

  it('prefetches next-month availability, skips disabled dates, and selects an available next-month date', async () => {
    const user = userEvent.setup();
    mockFetchDirectory.mockResolvedValueOnce({
      ...optionalDirectory,
      maxAdvanceBookingDays: 3,
      windowDates: ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'],
    });
    mockFetchMonthAvailability
      .mockResolvedValueOnce({
        month: '2026-12',
        checkedDates: ['2026-12-30', '2026-12-31'],
        availableDates: ['2026-12-31'],
      })
      .mockResolvedValueOnce({
        month: '2027-01',
        checkedDates: ['2027-01-01', '2027-01-02'],
        availableDates: ['2027-01-02'],
      });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith('pk-alpha', 'svc-1', '2026-12');
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /2026-12-31/ })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));

    await waitFor(() => {
      expect(mockFetchMonthAvailability).toHaveBeenCalledWith('pk-alpha', 'svc-1', '2027-01');
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /2027-01-01/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /2027-01-02/ })).toBeEnabled();
    });

    await user.click(screen.getByRole('button', { name: /2027-01-01/ }));
    expect(screen.queryByRole('button', { name: /Thay đổi/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /2027-01-02/ }));
    await waitFor(() => {
      expect(mockFetchSlots).toHaveBeenCalledWith('pk-alpha', 'svc-1', '2027-01-02');
    });
    expect(await screen.findByRole('button', { name: /Thay đổi/i })).toBeInTheDocument();
  });

  it('supports phone-only Widget SSO in presentation="widget" and degrades safely when localStorage/sessionStorage throw SecurityError', async () => {
    const user = userEvent.setup();
    const onBookingCompleted = jest.fn();

    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: {
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-widget-phone',
        verifiedEmail: '',
        claimedPhone: '0901234567',
        assertedFullName: 'Nguyễn Văn Khách',
        source: 'widget',
        issuedAt: '2026-12-12T06:50:00.000Z',
        expiresAt: '2026-12-12T07:20:00.000Z',
      },
    });
    mockHoldSlot.mockResolvedValueOnce({
      slotId: 'slot-1',
      holdingToken: 'hold-widget-1',
      holdingExpiresAt: '2026-12-12 09:10:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockResolvedValueOnce({
      appointment: {
        appointmentCode: 'APT-20261212-0099',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        serviceId: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        slotId: 'slot-1',
        workDate: '2026-12-12',
        slotStart: '09:00',
        slotEnd: '09:30',
        customerName: 'Nguyễn Văn Khách',
        customerPhoneMasked: '090****567',
        requestedProviderId: null,
        requestedProviderCode: null,
        requestedProviderName: null,
        status: 'CONFIRMED',
        canModify: true,
        createdAt: '2026-12-12T07:02:00.000Z',
        bookedFor: 'self',
      },
      session: {
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-widget-phone',
        verifiedEmail: 'khach.moi@example.vn',
        claimedPhone: '0901234567',
        assertedFullName: 'Nguyễn Văn Khách',
        source: 'widget',
        issuedAt: '2026-12-12T06:50:00.000Z',
        expiresAt: '2026-12-12T07:20:00.000Z',
      },
    });

    const securityError = new DOMException(
      'Storage access is denied in third-party iframe',
      'SecurityError'
    );
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw securityError;
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw securityError;
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
        presentation="widget"
        onBookingCompleted={onBookingCompleted}
      />
    );

    const mainEl = document.querySelector('main[data-presentation="widget"]');
    expect(mainEl).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Quay lại danh mục dịch vụ/ })
    ).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    expect(mockHoldSlot).toHaveBeenCalledTimes(1);
    const phoneInput = await screen.findByLabelText('Số điện thoại liên hệ');
    expect(phoneInput).toHaveAttribute('readonly');
    expect(phoneInput).toHaveValue('0901234567');

    const nameInput = screen.getByLabelText('Họ và tên');
    expect(nameInput).toHaveValue('Nguyễn Văn Khách');

    const emailInput = screen.getByLabelText('Email xác nhận');
    expect(emailInput).not.toHaveAttribute('readonly');
    expect(emailInput).toHaveValue('');

    await user.type(emailInput, 'khach.moi@example.vn');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    await waitFor(() => {
      expect(onBookingCompleted).toHaveBeenCalledTimes(1);
    });
    expect(onBookingCompleted.mock.calls[0]?.[0]?.appointment.appointmentCode).toBe(
      'APT-20261212-0099'
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('renders a back link to the tenant service catalog in web mode', async () => {
    mockFetchServices.mockResolvedValue(sampleServices);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        presentation="web"
      />
    );

    const backLink = await screen.findByRole('link', { name: /Quay lại danh mục dịch vụ/ });
    expect(backLink).toHaveAttribute('href', '/pk-alpha');
  });

  it('skips focus on initial mount and moves focus to the active step heading across Step 1, 2, 3, release, expiry, and conflict transitions', async () => {
    const user = userEvent.setup();
    mockHoldSlot.mockResolvedValue({
      slotId: 'slot-1',
      holdingToken: 'hold-focus-1',
      holdingExpiresAt: '2026-12-12T07:05:00.000Z',
      status: 'HOLDING',
    });
    mockReleaseSlot.mockResolvedValue(undefined);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    const step1Heading = await screen.findByRole('heading', { level: 2, name: 'Dịch vụ' });
    expect(step1Heading).toHaveAttribute('tabindex', '-1');
    // Initial mount must not steal focus to Step 1 heading
    expect(step1Heading).not.toHaveFocus();

    // Step 1 -> Step 2
    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    const step2Heading = await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' });
    expect(step2Heading).toHaveFocus();

    // Step 2 -> Step 1 via "Thay đổi"
    await user.click(screen.getByRole('button', { name: /Thay đổi/i }));
    const returnedStep1Heading = await screen.findByRole('heading', { level: 2, name: 'Dịch vụ' });
    expect(returnedStep1Heading).toHaveFocus();

    // Step 1 -> Step 2 -> Step 3
    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    const step3Heading = await screen.findByRole('heading', {
      level: 2,
      name: 'Thông tin liên hệ',
    });
    expect(step3Heading).toHaveFocus();

    // Step 3 -> Step 2 via hold release ("Hủy giữ chỗ")
    await user.click(screen.getByRole('button', { name: /Hủy giữ chỗ/i }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })).toHaveFocus();

    // Step 2 -> Step 3 -> Step 2 via slot conflict recovery (409 on submit)
    mockCreateAppointment.mockRejectedValueOnce(
      new BookingApiError({
        status: 409,
        errorCode: 'APPT_002',
        message: 'Khung giờ này vừa được giữ chỗ bởi khách khác. Chọn khung giờ liền kề bên dưới.',
      })
    );
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Thông tin liên hệ' })
    ).toHaveFocus();
    await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })).toHaveFocus();

    // Step 2 -> Step 3 -> Step 2 via hold expiry
    mockHoldSlot.mockResolvedValueOnce({
      slotId: 'slot-1',
      holdingToken: 'hold-focus-expiring',
      holdingExpiresAt: '2026-12-12T06:59:59.000Z',
      status: 'HOLDING',
    });
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 2, name: 'Chọn khung giờ' })).toHaveFocus();
    });
  });

  it('renders a compact service summary row with Đổi dịch vụ modal sheet when initialServiceId is valid, resets service point/date on switch, and restores focus', async () => {
    const user = userEvent.setup();
    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    const changeServiceButton = await screen.findByRole('button', { name: 'Đổi dịch vụ' });
    expect(changeServiceButton).toHaveClass('min-h-[44px]');
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText(/30 phút · 200\.000/)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Dịch vụ' })).not.toBeInTheDocument();

    // Select an explicit service point and date, then return to Step 1
    await user.click(await screen.findByRole('radio', { name: /Bác sĩ Lan/i }));
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();
    await user.click(screen.getByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /Thay đổi/i }));

    // Open service switcher sheet and dismiss via Escape -> preserves service & service point and restores focus
    const triggerAfterReturn = screen.getByRole('button', { name: 'Đổi dịch vụ' });
    await user.click(triggerAfterReturn);

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('heading', { name: 'Chọn dịch vụ' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Đóng' })).toBeInTheDocument();
    expect(within(sheet).getByRole('radio', { name: /Khám tổng quát/i })).toBeChecked();
    expect(within(sheet).getByRole('radio', { name: /Xét nghiệm máu/i })).not.toBeChecked();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(triggerAfterReturn).toHaveFocus();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();

    // Open sheet and dismiss via Đóng button -> preserves state and restores focus
    await user.click(triggerAfterReturn);
    const sheetBeforeClose = await screen.findByRole('dialog');
    await user.click(within(sheetBeforeClose).getByRole('button', { name: 'Đóng' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(triggerAfterReturn).toHaveFocus();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();

    // Open sheet and pick another service -> stays open until Xác nhận is clicked, then updates summary, resets service point/date, restores focus
    await user.click(triggerAfterReturn);
    const sheetForSwitch = await screen.findByRole('dialog');
    await user.click(within(sheetForSwitch).getByRole('radio', { name: /Xét nghiệm máu/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(within(sheetForSwitch).getByRole('radio', { name: /Xét nghiệm máu/i })).toBeChecked();

    await user.click(within(sheetForSwitch).getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Đổi dịch vụ' })).toHaveFocus();
    expect(screen.getByText('Xét nghiệm máu')).toBeInTheDocument();
    expect(screen.getByText(/15 phút · 120\.000/)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFetchDirectory).toHaveBeenCalledWith('pk-alpha', 'svc-2');
    });
    expect(await screen.findByRole('radio', { name: /Để cơ sở sắp xếp/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).not.toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('allows keyboard ArrowDown browsing across 3+ services without closing and commits only on Xác nhận', async () => {
    const user = userEvent.setup();
    const threeServices = [
      ...sampleServices,
      {
        id: 'svc-3',
        serviceCode: 'SVC-003',
        serviceName: 'Siêu âm tổng quát',
        standardDuration: 45,
        price: 350000,
        status: 'ACTIVE' as const,
      },
    ];
    mockFetchServices.mockResolvedValue(threeServices);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await screen.findByRole('button', { name: 'Đổi dịch vụ' });
    await user.click(await screen.findByRole('radio', { name: /Bác sĩ Lan/i }));
    await user.click(screen.getByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /Thay đổi/i }));

    mockFetchDirectory.mockClear();

    const changeServiceButton = screen.getByRole('button', { name: 'Đổi dịch vụ' });
    await user.click(changeServiceButton);

    const dialog = await screen.findByRole('dialog');
    const firstRadio = within(dialog).getByRole('radio', { name: /Khám tổng quát/i });
    const secondRadio = within(dialog).getByRole('radio', { name: /Xét nghiệm máu/i });
    const thirdRadio = within(dialog).getByRole('radio', { name: /Siêu âm tổng quát/i });

    await user.tab();
    expect(firstRadio).toHaveFocus();
    expect(firstRadio).toBeChecked();

    await user.keyboard('{ArrowDown>}');
    await waitFor(() => {
      expect(secondRadio).toHaveFocus();
      expect(secondRadio).toBeChecked();
    });
    await user.keyboard('{/ArrowDown}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(mockFetchDirectory).not.toHaveBeenCalled();

    await user.keyboard('{ArrowDown>}');
    await waitFor(() => {
      expect(thirdRadio).toHaveFocus();
      expect(thirdRadio).toBeChecked();
    });
    await user.keyboard('{/ArrowDown}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(mockFetchDirectory).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Đổi dịch vụ' })).toHaveFocus();
    expect(screen.getByText('Siêu âm tổng quát')).toBeInTheDocument();
    expect(screen.getByText(/45 phút · 350\.000/)).toBeInTheDocument();
    await waitFor(() => {
      expect(mockFetchDirectory).toHaveBeenCalledWith('pk-alpha', 'svc-3');
    });
    expect(await screen.findByRole('radio', { name: /Để cơ sở sắp xếp/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).not.toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('preserves service point, date, and does not trigger service reset or slot release on Escape, Cancel, and unchanged Confirm while restoring focus', async () => {
    const user = userEvent.setup();

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await screen.findByRole('button', { name: 'Đổi dịch vụ' });
    await user.click(await screen.findByRole('radio', { name: /Bác sĩ Lan/i }));
    await user.click(screen.getByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /Thay đổi/i }));

    mockFetchDirectory.mockClear();

    const trigger = await screen.findByRole('button', { name: 'Đổi dịch vụ' });
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 1. Change draft via ArrowDown, then press Escape -> preserves state, resets draft on reopen
    await user.click(trigger);
    let dialog = await screen.findByRole('dialog');
    await user.tab();
    await user.keyboard('{ArrowDown>}');
    await waitFor(() => {
      expect(within(dialog).getByRole('radio', { name: /Xét nghiệm máu/i })).toBeChecked();
    });
    await user.keyboard('{/ArrowDown}');
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
    expect(mockFetchDirectory).not.toHaveBeenCalled();
    expect(mockReleaseSlot).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 2. Reopen -> draft synced back to svc-1; select svc-2 then click Hủy -> preserves state
    await user.click(trigger);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /Khám tổng quát/i })).toBeChecked();
    await user.click(within(dialog).getByRole('radio', { name: /Xét nghiệm máu/i }));
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
    expect(mockFetchDirectory).not.toHaveBeenCalled();
    expect(mockReleaseSlot).not.toHaveBeenCalled();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    // 3. Reopen -> confirm unchanged service -> closes dialog, preserves state, restores focus
    await user.click(trigger);
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /Khám tổng quát/i })).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
    expect(mockFetchDirectory).not.toHaveBeenCalled();
    expect(mockReleaseSlot).not.toHaveBeenCalled();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Bác sĩ Lan/i })).toBeChecked();
    expect(screen.getByRole('button', { name: /2026-12-12/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('renders compact summary without Đổi dịch vụ when only one active service exists', async () => {
    mockFetchServices.mockResolvedValue([sampleServices[0]]);

    renderWithQuery(
      <AppointmentBookingScreen tenantSlug="pk-alpha" tenantName="Phòng khám Alpha" />
    );

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText(/30 phút · 200\.000/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đổi dịch vụ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Dịch vụ' })).not.toBeInTheDocument();
  });

  it('keeps inline RadioCardGroup when initialServiceId is missing or invalid with multiple services, then collapses to summary row after selection', async () => {
    const user = userEvent.setup();

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-does-not-exist"
      />
    );

    const inlineGroup = await screen.findByRole('radiogroup', { name: 'Dịch vụ' });
    expect(within(inlineGroup).getByRole('radio', { name: /Khám tổng quát/i })).toBeInTheDocument();
    expect(within(inlineGroup).getByRole('radio', { name: /Xét nghiệm máu/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đổi dịch vụ' })).not.toBeInTheDocument();

    await user.click(within(inlineGroup).getByRole('radio', { name: /Xét nghiệm máu/i }));

    expect(screen.queryByRole('radiogroup', { name: 'Dịch vụ' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đổi dịch vụ' })).toBeInTheDocument();
    expect(screen.getByText('Xét nghiệm máu')).toBeInTheDocument();
  });

  it('supports switching services via the modal sheet in widget presentation without breaking focus restoration', async () => {
    const user = userEvent.setup();

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
        presentation="widget"
      />
    );

    const changeServiceButton = await screen.findByRole('button', { name: 'Đổi dịch vụ' });
    expect(screen.queryByRole('radiogroup', { name: 'Dịch vụ' })).not.toBeInTheDocument();

    await user.click(changeServiceButton);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAttribute('data-presentation', 'widget');

    await user.click(within(dialog).getByRole('radio', { name: /Xét nghiệm máu/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Đổi dịch vụ' })).toHaveFocus();
    expect(screen.getByText('Xét nghiệm máu')).toBeInTheDocument();
  });

  it('applies high-contrast tokens to the delegated booking switch thumb and track in OFF and ON states', async () => {
    const user = userEvent.setup();

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));

    const delegatedSwitch = await screen.findByRole('switch', { name: /Đặt cho người khác/i });
    const track = delegatedSwitch.firstElementChild;
    const thumb = track?.firstElementChild;

    expect(delegatedSwitch).toHaveAttribute('aria-checked', 'false');
    expect(track).toHaveClass('border-nt-rule-strong', 'bg-nt-well');
    expect(thumb).toHaveClass('bg-nt-ink-muted');
    expect(thumb).not.toHaveClass('bg-nt-customer-card', 'bg-nt-tenant-brand-contrast');

    await user.click(delegatedSwitch);

    expect(delegatedSwitch).toHaveAttribute('aria-checked', 'true');
    expect(track).toHaveClass('border-nt-tenant-brand-border', 'bg-nt-tenant-brand');
    expect(track).not.toHaveClass('border-nt-tenant-brand');
    expect(thumb).toHaveClass('bg-nt-tenant-brand-contrast');
    expect(thumb).not.toHaveClass('bg-nt-customer-card', 'bg-nt-ink-muted');
  });

  it('refetches Time Slots and shows alternatives on 404 CAL_013 when holding a deleted slot', async () => {
    const user = userEvent.setup();

    mockFetchSlots.mockResolvedValueOnce(sampleSlots).mockResolvedValueOnce([sampleSlots[1]]);
    mockHoldSlot.mockRejectedValueOnce(
      new BookingApiError({
        status: 404,
        errorCode: 'CAL_013',
        message: 'Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.',
      })
    );

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    const conflictAlert = await screen.findByRole('alert');
    expect(conflictAlert).toHaveTextContent(
      'Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.'
    );
    expect(mockFetchSlots).toHaveBeenCalledTimes(2);
    expect(
      within(conflictAlert).getByRole('button', { name: /10:00 - 10:30/i })
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /09:00 - 09:30/i })).not.toBeInTheDocument();
  });

  it('preserves activeHold on Step 3 with an inline error when 409 APPT_008 is returned on submit', async () => {
    const user = userEvent.setup();

    mockHoldSlot.mockResolvedValueOnce({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-appt008',
      holdingExpiresAt: '2027-12-12 09:20:00',
      status: 'HOLDING',
    });
    mockCreateAppointment.mockRejectedValueOnce(
      new BookingApiError({
        status: 409,
        errorCode: 'APPT_008',
        message: 'Số điện thoại này đã có lịch hẹn cho khung giờ này.',
      })
    );

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    await user.type(await screen.findByLabelText('Họ và tên'), 'Nguyễn Văn An');
    await user.click(screen.getByRole('button', { name: 'Xác nhận đặt hẹn' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Số điện thoại này đã có lịch hẹn cho khung giờ này.'
    );
    // Remains on Step 3 with active hold intact and does not refetch slots as a slot conflict
    expect(
      screen.getByRole('heading', { level: 2, name: 'Thông tin liên hệ' })
    ).toBeInTheDocument();
    expect(screen.getByRole('timer')).toBeInTheDocument();
    expect(screen.getByText(/Giữ chỗ còn/i)).toBeInTheDocument();
    expect(mockFetchSlots).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['CAL_013', 404, 'Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.'],
    ['CAL_015', 400, 'Phiên giữ chỗ không còn hợp lệ. Vui lòng chọn lại khung giờ để tiếp tục.'],
    ['CAL_016', 400, 'Thời gian giữ chỗ đã hết hạn. Vui lòng chọn lại khung giờ để tiếp tục.'],
    ['APPT_010', 400, 'Thời gian giữ chỗ đã hết hạn. Vui lòng chọn lại khung giờ để tiếp tục.'],
    ['APPT_011', 400, 'Phiên giữ chỗ không còn hợp lệ. Vui lòng chọn lại khung giờ để tiếp tục.'],
  ])(
    'recovers cleanly to Step 2 and refetches slots when releasing hold fails with %s',
    async (errorCode, status, message) => {
      const user = userEvent.setup();

      mockHoldSlot.mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: `hold-tok-${errorCode}`,
        holdingExpiresAt: '2027-12-12 09:20:00',
        status: 'HOLDING',
      });
      mockReleaseSlot.mockRejectedValueOnce(
        new BookingApiError({
          status,
          errorCode,
          message,
        })
      );

      renderWithQuery(
        <AppointmentBookingScreen
          tenantSlug="pk-alpha"
          tenantName="Phòng khám Alpha"
          initialServiceId="svc-1"
        />
      );

      await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
      await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
      expect(await screen.findByLabelText('Họ và tên')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Hủy giữ chỗ' }));

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })
      ).toBeInTheDocument();
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      await waitFor(() => {
        expect(mockFetchSlots).toHaveBeenCalledTimes(2);
      });
    }
  );

  it('resets the visible calendar month when switching Service after browsing to a later month and keeps the month when switching Service Point', async () => {
    const user = userEvent.setup();
    const multiMonthDirectory = {
      ...optionalDirectory,
      maxAdvanceBookingDays: 30,
      windowDates: ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'],
      servicePoints: [
        {
          id: 'sp-1',
          staffCode: 'STF-01',
          fullName: 'Bác sĩ Lan',
          availableDates: ['2026-12-31', '2027-01-02'],
        },
        {
          id: 'sp-2',
          staffCode: 'STF-02',
          fullName: 'Bác sĩ Minh',
          availableDates: ['2026-12-30', '2027-01-01'],
        },
      ],
    };

    mockFetchDirectory.mockResolvedValue(multiMonthDirectory);
    mockFetchMonthAvailability.mockImplementation(async (slug, serviceId, month) => {
      void slug;
      void serviceId;
      if (month === '2026-12') {
        return {
          month,
          checkedDates: ['2026-12-30', '2026-12-31'],
          availableDates: ['2026-12-30', '2026-12-31'],
        };
      }
      return {
        month,
        checkedDates: ['2027-01-01', '2027-01-02'],
        availableDates: ['2027-01-01', '2027-01-02'],
      };
    });

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    expect(await screen.findByText('Tháng 12/2026')).toBeInTheDocument();

    // Visit svc-2 once so both svc-1 and svc-2 directories are cached (BookingDatePicker stays mounted on switch)
    await user.click(screen.getByRole('button', { name: 'Đổi dịch vụ' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Xét nghiệm máu/i }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Tháng 12/2026')).toBeInTheDocument();

    // Browse to next month (2027-01)
    await user.click(screen.getByRole('button', { name: 'Tháng sau' }));
    expect(await screen.findByText('Tháng 1/2027')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /2027-01-02/ })).toBeEnabled();
    });

    // Switching Service Point preserves the current visible month (2027-01) and keeps radio focus
    const minhRadio = screen.getByRole('radio', { name: /Bác sĩ Minh/i });
    await user.click(minhRadio);
    expect(screen.getByText('Tháng 1/2027')).toBeInTheDocument();
    expect(minhRadio).toHaveFocus();
    expect(screen.getByRole('button', { name: /2027-01-01/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /2027-01-02/ })).toBeDisabled();

    // Switch back to cached svc-1 via modal sheet -> resets visible month to 2026-12 with available dates enabled
    await user.click(screen.getByRole('button', { name: 'Đổi dịch vụ' }));
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: /Khám tổng quát/i }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(await screen.findByText('Tháng 12/2026')).toBeInTheDocument();
    expect(screen.queryByText(/Chưa có khung giờ trống trong tháng này/i)).not.toBeInTheDocument();

    const resetMonthDay = screen.getByRole('button', { name: /2026-12-31/ });
    expect(resetMonthDay).toBeEnabled();
    await user.click(resetMonthDay);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })
    ).toBeInTheDocument();
  });

  it.each([
    [
      'non-conflict 401 BookingApiError',
      new BookingApiError({
        status: 401,
        errorCode: 'AUTH_001',
        message: 'Phiên xác minh đã hết hạn. Vui lòng xác minh lại.',
      }),
      'Phiên xác minh đã hết hạn. Vui lòng xác minh lại.',
    ],
    [
      'network error',
      new Error('Network down'),
      'Không thể gia hạn giữ chỗ lúc này. Vui lòng thử lại.',
    ],
  ])(
    'clears activeHold, returns to Step 2 with alert, and refetches slots when extend re-hold fails with %s',
    async (label, reholdError, expectedMessage) => {
      void label;
      const user = userEvent.setup();

      mockHoldSlot
        .mockResolvedValueOnce({
          slotId: 'slot-1',
          holdingToken: 'hold-tok-initial',
          holdingExpiresAt: '2027-12-12 09:20:00',
          status: 'HOLDING',
        })
        .mockRejectedValueOnce(reholdError);
      mockReleaseSlot.mockResolvedValueOnce(undefined);

      renderWithQuery(
        <AppointmentBookingScreen
          tenantSlug="pk-alpha"
          tenantName="Phòng khám Alpha"
          initialServiceId="svc-1"
        />
      );

      await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
      await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
      expect(await screen.findByTestId('hold-countdown-banner')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Gia hạn giữ chỗ' }));

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })
      ).toBeInTheDocument();
      expect(screen.queryByTestId('hold-countdown-banner')).not.toBeInTheDocument();
      expect(await screen.findByRole('alert')).toHaveTextContent(expectedMessage);
      expect(mockReleaseSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1', 'hold-tok-initial');
      await waitFor(() => {
        expect(mockFetchSlots).toHaveBeenCalledTimes(2);
      });
    }
  );

  it.each([
    [
      '503 BookingApiError',
      new BookingApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Hệ thống đang bận. Vui lòng thử lại sau.',
      }),
      'Hệ thống đang bận. Vui lòng thử lại sau.',
    ],
    [
      'network error',
      new Error('ECONNRESET'),
      'Không thể gia hạn giữ chỗ lúc này. Vui lòng thử lại.',
    ],
  ])(
    'keeps activeHold on Step 3 and skips holdBookingSlot when extend release fails with %s',
    async (label, releaseError, expectedMessage) => {
      void label;
      const user = userEvent.setup();

      mockHoldSlot.mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-keep',
        holdingExpiresAt: '2027-12-12 09:20:00',
        status: 'HOLDING',
      });
      mockReleaseSlot.mockRejectedValueOnce(releaseError);

      renderWithQuery(
        <AppointmentBookingScreen
          tenantSlug="pk-alpha"
          tenantName="Phòng khám Alpha"
          initialServiceId="svc-1"
        />
      );

      await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
      await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
      expect(await screen.findByTestId('hold-countdown-banner')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Gia hạn giữ chỗ' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(expectedMessage);
      expect(mockHoldSlot).toHaveBeenCalledTimes(1);
      expect(
        screen.getByRole('heading', { level: 2, name: 'Thông tin liên hệ' })
      ).toBeInTheDocument();
      expect(screen.getByTestId('hold-countdown-banner')).toBeInTheDocument();
    }
  );

  it('ignores late holdBookingSlot resolution and releases the late token when hold expires while extend is in flight', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-12T08:00:00.000Z'));
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    let resolveLateHold!: (value: {
      slotId: string;
      holdingToken: string;
      holdingExpiresAt: string;
      status: 'HOLDING';
    }) => void;
    const lateHoldPromise = new Promise<{
      slotId: string;
      holdingToken: string;
      holdingExpiresAt: string;
      status: 'HOLDING';
    }>((resolve) => {
      resolveLateHold = resolve;
    });

    mockHoldSlot
      .mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-expiring',
        holdingExpiresAt: '2026-12-12 08:00:05',
        status: 'HOLDING',
      })
      .mockReturnValueOnce(lateHoldPromise);
    mockReleaseSlot.mockResolvedValue(undefined);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));
    expect(await screen.findByTestId('hold-countdown-banner')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Gia hạn giữ chỗ' }));

    await waitFor(() => {
      expect(mockHoldSlot).toHaveBeenCalledTimes(2);
    });

    act(() => {
      jest.advanceTimersByTime(5_000);
    });

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Chọn khung giờ' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('hold-countdown-banner')).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Thời gian giữ chỗ đã hết hạn');

    await act(async () => {
      resolveLateHold({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-late',
        holdingExpiresAt: '2026-12-12 08:10:00',
        status: 'HOLDING',
      });
      await Promise.resolve();
    });

    expect(screen.queryByTestId('hold-countdown-banner')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Chọn khung giờ' })).toBeInTheDocument();
    await waitFor(() => {
      expect(mockReleaseSlot).toHaveBeenCalledWith('pk-alpha', 'slot-1', 'hold-tok-late');
    });
  });

  it('prevents overlapping release-then-hold calls on synchronous double-click of Gia hạn giữ chỗ', async () => {
    const user = userEvent.setup();

    let resolveRelease!: () => void;
    const releasePromise = new Promise<void>((resolve) => {
      resolveRelease = resolve;
    });

    mockHoldSlot
      .mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-dbl',
        holdingExpiresAt: '2027-12-12 09:20:00',
        status: 'HOLDING',
      })
      .mockResolvedValueOnce({
        slotId: 'slot-1',
        holdingToken: 'hold-tok-dbl-2',
        holdingExpiresAt: '2027-12-12 09:30:00',
        status: 'HOLDING',
      });
    mockReleaseSlot.mockReturnValueOnce(releasePromise);

    renderWithQuery(
      <AppointmentBookingScreen
        tenantSlug="pk-alpha"
        tenantName="Phòng khám Alpha"
        initialServiceId="svc-1"
      />
    );

    await user.click(await screen.findByRole('button', { name: /2026-12-12/ }));
    await user.click(await screen.findByRole('button', { name: /09:00 - 09:30/i }));

    const extendButton = await screen.findByRole('button', { name: 'Gia hạn giữ chỗ' });
    act(() => {
      extendButton.click();
      extendButton.click();
    });

    expect(mockReleaseSlot).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRelease();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockHoldSlot).toHaveBeenCalledTimes(2);
    });
    expect(mockReleaseSlot).toHaveBeenCalledTimes(1);
  });
});
