import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { TooltipProvider } from '@/components/ui/tooltip';
import { toTenantWorkDate } from '@/lib/bff/server-clock';

import {
  cancelCounterAppointment,
  checkInDeskAppointment,
  fetchCounterAppointments,
  fetchCounterReceptionPoints,
  fetchCounterRescheduleSlots,
  immediateIntakeAppointment,
  issueDeskWalkIn,
  reassignAppointmentServicePoint,
  rescheduleCounterAppointment,
  type CounterAppointmentsResult,
} from './counter-intake-api';
import { CounterIntakeScreen, type CounterIntakeScreenProps } from './counter-intake-screen';
import type { CounterReceptionPoint } from './counter-intake.schema';
import { CounterApiError, fetchCounterServices, fetchCounterSnapshot } from './counter-api';
import type {
  CounterAppointment,
  CounterService,
  CounterSnapshot,
  CounterTicket,
} from './counter-snapshot.schema';
import {
  COUNTER_RECEPTION_POINT_STORAGE_KEY,
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import type { TimeSlot } from '@/features/booking/booking.schema';

jest.mock('./counter-api', () => {
  const actual = jest.requireActual('./counter-api');
  return {
    ...actual,
    fetchCounterServices: jest.fn(),
    fetchCounterSnapshot: jest.fn(),
  };
});

jest.mock('./counter-intake-api', () => ({
  fetchCounterReceptionPoints: jest.fn(),
  fetchCounterReceptionQr: jest.fn(),
  checkInDeskAppointment: jest.fn(),
  issueDeskWalkIn: jest.fn(),
  fetchCounterAppointments: jest.fn(),
  cancelCounterAppointment: jest.fn(),
  rescheduleCounterAppointment: jest.fn(),
  fetchCounterRescheduleSlots: jest.fn(),
  reassignAppointmentServicePoint: jest.fn(),
  immediateIntakeAppointment: jest.fn(),
}));

const mockedFetchPoints = fetchCounterReceptionPoints as jest.MockedFunction<
  typeof fetchCounterReceptionPoints
>;
const mockedFetchServices = fetchCounterServices as jest.MockedFunction<
  typeof fetchCounterServices
>;
const mockedFetchSnapshot = fetchCounterSnapshot as jest.MockedFunction<
  typeof fetchCounterSnapshot
>;
const mockedFetchAppointments = fetchCounterAppointments as jest.MockedFunction<
  typeof fetchCounterAppointments
>;
const mockedCheckIn = checkInDeskAppointment as jest.MockedFunction<typeof checkInDeskAppointment>;
const mockedIssueWalkIn = issueDeskWalkIn as jest.MockedFunction<typeof issueDeskWalkIn>;
const mockedCancel = cancelCounterAppointment as jest.MockedFunction<
  typeof cancelCounterAppointment
>;
const mockedReschedule = rescheduleCounterAppointment as jest.MockedFunction<
  typeof rescheduleCounterAppointment
>;
const mockedFetchSlots = fetchCounterRescheduleSlots as jest.MockedFunction<
  typeof fetchCounterRescheduleSlots
>;
const mockedReassign = reassignAppointmentServicePoint as jest.MockedFunction<
  typeof reassignAppointmentServicePoint
>;
const mockedImmediateIntake = immediateIntakeAppointment as jest.MockedFunction<
  typeof immediateIntakeAppointment
>;

const TODAY = toTenantWorkDate();

function makePoint(overrides: Partial<CounterReceptionPoint> = {}): CounterReceptionPoint {
  return {
    id: 'rp-1',
    pointCode: 'LOBBY-01',
    pointName: 'Sảnh chính',
    locationLabel: 'Tầng 1',
    serviceId: null,
    serviceCode: null,
    serviceName: null,
    qrMode: 'DYNAMIC',
    rotationSeconds: 60,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeService(overrides: Partial<CounterService> = {}): CounterService {
  return {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeAppointment(overrides: Partial<CounterAppointment> = {}): CounterAppointment {
  return {
    id: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    tenantCode: 'pk-alpha',
    tenantName: 'Phòng khám Alpha',
    userId: 'u-1',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    slotId: 'slot-1',
    workDate: TODAY,
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    customerEmail: 'a@example.com',
    notes: null,
    cancellationReason: null,
    requestedProviderId: null,
    requestedProviderCode: null,
    requestedProviderName: null,
    qrToken: null,
    status: 'CONFIRMED',
    canModify: true,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeTicket(overrides: Partial<CounterTicket> = {}): CounterTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    workDate: TODAY,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentId: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    receptionPointId: 'rp-1',
    receptionPointName: 'Sảnh chính',
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'APPOINTMENT',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    currentServingNumber: null,
    queuePosition: 1,
    peopleAheadCount: 0,
    estimatedWaitMinutes: 0,
    approachingTurnAlert: false,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    ...overrides,
  };
}

function makeSlot(overrides: Partial<TimeSlot> = {}): TimeSlot {
  return {
    id: 'slot-1',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: TODAY,
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    capacityPerSlot: 2,
    bookedCount: 0,
    availableCount: 2,
    status: 'AVAILABLE',
    ...overrides,
  };
}

function makeApiError(
  status: number,
  errorCode: string,
  message: string,
  options: {
    fieldErrors?: Record<string, string>;
    meta?: Record<string, unknown>;
  } = {}
): CounterApiError {
  return new CounterApiError(message, status, {
    errorCode,
    fieldErrors: options.fieldErrors,
    meta: options.meta,
  });
}

const points: CounterReceptionPoint[] = [
  makePoint({ id: 'rp-1', pointName: 'Sảnh chính', locationLabel: 'Tầng 1' }),
  makePoint({
    id: 'rp-2',
    pointCode: 'DESK-01',
    pointName: 'Quầy Dịch vụ',
    locationLabel: null,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
  }),
  makePoint({
    id: 'rp-inactive',
    pointCode: 'OLD-01',
    pointName: 'Quầy cũ',
    status: 'INACTIVE',
  }),
];

const services: CounterService[] = [
  makeService({ id: 'svc-1', serviceName: 'Khám tổng quát' }),
  makeService({ id: 'svc-2', serviceCode: 'SVC-0002', serviceName: 'Tư vấn' }),
  makeService({ id: 'svc-inactive', serviceName: 'Dịch vụ cũ', status: 'INACTIVE' }),
];

const appointments: CounterAppointment[] = [
  makeAppointment({
    id: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    status: 'CONFIRMED',
  }),
  makeAppointment({
    id: 'apt-2',
    appointmentCode: 'APT-20261220-0002',
    customerName: 'Trần Thị B',
    customerPhone: '0912345678',
    serviceId: 'svc-2',
    serviceName: 'Tư vấn',
    status: 'CONFIRMED',
  }),
  makeAppointment({
    id: 'apt-3',
    appointmentCode: 'APT-20261220-0003',
    customerName: 'Lê Văn C',
    customerPhone: '0923456789',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    status: 'CANCELLED',
  }),
  makeAppointment({
    id: 'apt-missing',
    appointmentCode: 'APT-20261220-0004',
    customerName: 'Phạm Thị D',
    serviceId: null,
    serviceName: null,
    status: 'CONFIRMED',
  }),
  makeAppointment({
    id: 'apt-other',
    appointmentCode: 'APT-20261221-0001',
    workDate: '2099-01-01',
    customerName: 'Khách ngày khác',
  }),
];

function renderScreen(
  props: Partial<CounterIntakeScreenProps> = {},
  options: { searchParams?: string; onUrlUpdate?: (event: { queryString: string }) => void } = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={0} disableHoverableContent={false}>
        <NuqsTestingAdapter
          searchParams={options.searchParams ?? ''}
          onUrlUpdate={options.onUrlUpdate}
          hasMemory
        >
          <CounterIntakeScreen
            tenantSlug="pk-alpha"
            tenantCode="pk-alpha"
            userId="cs-1"
            {...props}
          />
        </NuqsTestingAdapter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

async function waitForRows() {
  await screen.findByTestId('appointment-row-APT-20261220-0001');
}

function makeSnapshot(overrides: Partial<CounterSnapshot> = {}): CounterSnapshot {
  return {
    board: {
      workDate: TODAY,
      serviceId: null,
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      servicePoints: [
        {
          staffId: 'sp-1',
          staffCode: 'SP-01',
          fullName: 'Bác sĩ Lan',
          busyServingCount: 0,
          servedCountToday: 1,
          available: true,
        },
        {
          staffId: 'sp-2',
          staffCode: 'SP-02',
          fullName: 'Bác sĩ Minh',
          busyServingCount: 1,
          servedCountToday: 3,
          available: false,
        },
      ],
    },
    appointments,
    tickets: [],
    serverTimeUtc: '2026-12-20T09:00:00Z',
    tenantTimeZone: 'UTC',
    ...overrides,
  };
}

describe('CounterIntakeScreen', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockedFetchPoints.mockResolvedValue(points);
    mockedFetchServices.mockResolvedValue(services);
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot());
    mockedFetchAppointments.mockResolvedValue({
      appointments,
      tenantTimeZone: 'UTC',
    });
    mockedFetchSlots.mockResolvedValue([makeSlot()]);
    mockedCheckIn.mockResolvedValue(makeTicket());
    mockedIssueWalkIn.mockResolvedValue(
      makeTicket({ id: 't-2', ticketCode: 'B-002', customerType: 'WALK_IN' })
    );
    mockedCancel.mockResolvedValue(
      makeAppointment({ id: 'apt-1', appointmentCode: 'APT-20261220-0001', status: 'CANCELLED' })
    );
    mockedReschedule.mockResolvedValue(
      makeAppointment({
        id: 'apt-1',
        appointmentCode: 'APT-20261220-0001',
        slotId: 'slot-1',
        slotStart: '10:00:00',
        slotEnd: '10:30:00',
      })
    );
    mockedReassign.mockResolvedValue(
      makeAppointment({
        id: 'apt-1',
        appointmentCode: 'APT-20261220-0001',
        requestedProviderId: 'sp-1',
        requestedProviderName: 'Bác sĩ Lan',
      })
    );
    mockedImmediateIntake.mockResolvedValue(
      makeTicket({
        id: 't-imm',
        ticketCode: 'A-099',
        status: 'SERVING',
        providerId: 'sp-1',
        providerName: 'Bác sĩ Lan',
      })
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('requires an active Reception Point before enabling intake and hides non-today Appointments', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();

    const pointSelect = screen.getByLabelText('Điểm tiếp đón');
    expect(pointSelect).toHaveValue('');
    expect(screen.getByTestId('intake-point-required')).toBeInTheDocument();
    expect(screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check-in lịch hẹn' })).toBeDisabled();
    expect(screen.queryByTestId('appointment-row-APT-20261221-0001')).not.toBeInTheDocument();
    expect(screen.getByTestId('appointment-row-APT-20261220-0001')).toBeInTheDocument();

    fireEvent.submit(screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn').closest('form')!);
    expect(await screen.findByTestId('appointment-general-error')).toHaveTextContent(
      'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.'
    );

    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));
    expect(screen.getByLabelText('Dịch vụ')).toBeDisabled();
    expect(screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lấy số vãng lai' })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)').closest('form')!);
    expect(await screen.findByTestId('walkin-general-error')).toHaveTextContent(
      'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.'
    );

    await user.selectOptions(pointSelect, 'rp-1');
    expect(pointSelect).toHaveValue('rp-1');
    expect(readRememberedReceptionPointId('pk-alpha', 'cs-1')).toBe('rp-1');
    expect(screen.getByTestId('appointment-row-APT-20261220-0001')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Lịch hẹn' }));
    expect(screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn')).toBeEnabled();
  });

  it('wires complete tablist and tabpanel ARIA with roving tabindex and arrow navigation', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();

    const tablist = screen.getByRole('tablist', { name: 'Hình thức tiếp nhận' });
    expect(tablist.className).toContain('border-nt-rule-strong');
    const appointmentTab = within(tablist).getByRole('tab', { name: 'Lịch hẹn' });
    const walkInTab = within(tablist).getByRole('tab', { name: 'Khách vãng lai' });

    expect(appointmentTab).toHaveAttribute('id', 'intake-tab-appointment');
    expect(appointmentTab).toHaveAttribute('aria-controls', 'intake-panel-appointment');
    expect(appointmentTab).toHaveAttribute('aria-selected', 'true');
    expect(appointmentTab.className).toContain('data-[state=active]:border-nt-rule-strong');
    expect(walkInTab).toHaveAttribute('id', 'intake-tab-walkin');
    expect(walkInTab).toHaveAttribute('aria-controls', 'intake-panel-walkin');
    expect(walkInTab).toHaveAttribute('aria-selected', 'false');

    const appointmentPanel = screen.getByRole('tabpanel', { name: 'Lịch hẹn' });
    expect(appointmentPanel).toHaveAttribute('id', 'intake-panel-appointment');
    expect(appointmentPanel).toHaveAttribute('aria-labelledby', 'intake-tab-appointment');
    expect(appointmentPanel).toHaveAttribute('tabindex', '0');

    act(() => {
      appointmentTab.focus();
    });
    expect(appointmentTab).toHaveFocus();
    expect(appointmentTab).toHaveAttribute('tabindex', '0');
    expect(walkInTab).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowRight}');
    expect(walkInTab).toHaveAttribute('aria-selected', 'true');
    expect(walkInTab).toHaveAttribute('tabindex', '0');
    expect(appointmentTab).toHaveAttribute('tabindex', '-1');
    expect(walkInTab).toHaveFocus();
    const walkInPanel = screen.getByRole('tabpanel', { name: 'Khách vãng lai' });
    expect(walkInPanel).toHaveAttribute('id', 'intake-panel-walkin');
    expect(walkInPanel).toHaveAttribute('aria-labelledby', 'intake-tab-walkin');
    expect(walkInPanel).toHaveAttribute('tabindex', '0');

    await user.keyboard('{ArrowLeft}');
    expect(appointmentTab).toHaveAttribute('aria-selected', 'true');
    expect(appointmentTab).toHaveFocus();

    await user.keyboard('{End}');
    expect(walkInTab).toHaveAttribute('aria-selected', 'true');
    expect(walkInTab).toHaveFocus();

    await user.keyboard('{Home}');
    expect(appointmentTab).toHaveAttribute('aria-selected', 'true');
    expect(appointmentTab).toHaveFocus();

    await user.keyboard('{Tab}');
    expect(appointmentTab).toHaveAttribute('aria-selected', 'true');
  });

  it('preserves a newer Reception Point selection when a refresh resolves late', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();

    let resolvePoints: (value: CounterReceptionPoint[]) => void = () => {};
    mockedFetchPoints.mockReturnValueOnce(
      new Promise<CounterReceptionPoint[]>((resolve) => {
        resolvePoints = resolve;
      })
    );

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    const pointSelect = screen.getByLabelText('Điểm tiếp đón');
    expect(pointSelect).toBeDisabled();
    fireEvent.change(pointSelect, { target: { value: 'rp-2' } });
    expect(pointSelect).toHaveValue('rp-2');

    await act(async () => {
      resolvePoints(points);
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('rp-2');
    });
  });

  it('ignores a stale Appointments refresh that resolves after a newer reload', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();

    let resolveStale: (value: CounterAppointmentsResult) => void = () => {};
    const staleRefresh = new Promise<CounterAppointmentsResult>((resolve) => {
      resolveStale = resolve;
    });
    const newerAppointments = [
      makeAppointment({
        id: 'apt-new',
        appointmentCode: 'APT-20261220-0099',
        customerName: 'Khách mới',
      }),
    ];
    mockedFetchAppointments
      .mockReturnValueOnce(staleRefresh)
      .mockResolvedValueOnce({ appointments: newerAppointments, tenantTimeZone: 'UTC' });

    await user.click(screen.getByRole('button', { name: 'Tải lại lịch hẹn' }));
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    await user.type(screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn'), 'APT-20261220-0001');
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));

    expect(await screen.findByTestId('appointment-row-APT-20261220-0099')).toBeInTheDocument();

    await act(async () => {
      resolveStale({ appointments, tenantTimeZone: 'UTC' });
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('appointment-row-APT-20261220-0099')).toBeInTheDocument();
    expect(screen.queryByTestId('appointment-row-APT-20261220-0001')).not.toBeInTheDocument();
  });

  it('restores a remembered ACTIVE Reception Point and clears an INACTIVE remembered point', async () => {
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-1');
    const first = renderScreen();
    await waitForRows();
    await waitFor(() => {
      expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('rp-1');
    });
    expect(screen.getByText('Tầng 1')).toBeInTheDocument();
    first.unmount();

    window.localStorage.clear();
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-inactive');
    renderScreen();
    await waitForRows();
    expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('');
    await waitFor(() => {
      expect(readRememberedReceptionPointId('pk-alpha', 'cs-1')).toBeNull();
    });
    expect(window.localStorage.getItem(COUNTER_RECEPTION_POINT_STORAGE_KEY)).toContain('{}');
  });

  it('shows an empty Reception Point notice when none are ACTIVE', async () => {
    mockedFetchPoints.mockResolvedValueOnce([makePoint({ id: 'rp-inactive', status: 'INACTIVE' })]);
    renderScreen();
    await waitForRows();
    expect(
      screen.getByText(
        'Chưa có Điểm tiếp đón đang hoạt động. Vui lòng liên hệ Quản trị viên cơ sở.'
      )
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Điểm tiếp đón')).toBeDisabled();
  });

  it('scopes and locks the Service picker for a Reception Point carrying serviceId', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();

    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-2');
    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));
    expect(screen.queryByLabelText('Dịch vụ')).not.toBeInTheDocument();
    expect(document.querySelector('[data-scoped-service="true"]')).toHaveTextContent(
      'Khám tổng quát'
    );

    const row2 = screen.getByTestId('appointment-row-APT-20261220-0002');
    const blockedCheckInButton = within(row2).getByRole('button', { name: 'Check-in nhanh' });
    expect(blockedCheckInButton).not.toBeDisabled();
    expect(blockedCheckInButton).toHaveAttribute('aria-disabled', 'true');
    expect(blockedCheckInButton).not.toHaveAttribute('title');
    expect(blockedCheckInButton).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    act(() => {
      blockedCheckInButton.focus();
    });
    expect(blockedCheckInButton).toHaveFocus();
    const checkInTooltip = await screen.findByRole('tooltip');
    expect(checkInTooltip).toHaveTextContent('Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón.');
    expect(blockedCheckInButton).toHaveAttribute('aria-describedby', checkInTooltip.id);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    await user.hover(blockedCheckInButton);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón.'
    );
    await user.click(blockedCheckInButton);
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(mockedCheckIn).not.toHaveBeenCalled();

    const activeCheckInButton = within(
      screen.getByTestId('appointment-row-APT-20261220-0001')
    ).getByRole('button', {
      name: 'Check-in nhanh',
    });
    expect(activeCheckInButton).not.toHaveAttribute('aria-disabled');
    expect(activeCheckInButton).not.toHaveAttribute('aria-describedby');

    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));
    await user.type(screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)'), '0901234567');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await waitFor(() => {
      expect(mockedIssueWalkIn).toHaveBeenCalledWith({
        receptionPointId: 'rp-2',
        serviceId: 'svc-1',
        customerPhone: '0901234567',
      });
    });
  });

  it('submits Appointment check-in by code and QR token, validates empty input, and shows the issued ticket', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    const appointmentFieldError = await screen.findByText(
      'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.'
    );
    expect(appointmentFieldError).toHaveAttribute('role', 'alert');
    expect(mockedCheckIn).not.toHaveBeenCalled();

    const appointmentInput = screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn');
    const appointmentHint = screen.getByText(
      'Nhập mã lịch hẹn hoặc quét mã QR lịch hẹn của khách.'
    );
    expect(appointmentInput).toHaveAttribute('aria-invalid', 'true');
    const describedByIds = (appointmentInput.getAttribute('aria-describedby') ?? '').split(/\s+/);
    expect(describedByIds).toContain(appointmentFieldError.id);
    expect(describedByIds).toContain(appointmentHint.id);
    await user.type(appointmentInput, '  APT-20261220-0001  ');
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));

    await waitFor(() => {
      expect(mockedCheckIn).toHaveBeenCalledWith({
        receptionPointId: 'rp-1',
        appointmentId: 'APT-20261220-0001',
      });
    });
    const notice = await screen.findByTestId('intake-issued-ticket');
    expect(notice).toHaveTextContent('Đã check-in lịch hẹn');
    expect(notice).toHaveTextContent('A-001');
    expect(notice).toHaveTextContent('Sảnh chính');
    expect(appointmentInput).toHaveValue('');
    await waitFor(() => {
      expect(mockedFetchAppointments.mock.calls.length).toBeGreaterThan(1);
    });

    await user.type(
      appointmentInput,
      'signed.appointment.qr.token.with.more.characters.than.forty.eight'
    );
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    await waitFor(() => {
      expect(mockedCheckIn).toHaveBeenLastCalledWith({
        receptionPointId: 'rp-1',
        qrToken: 'signed.appointment.qr.token.with.more.characters.than.forty.eight',
      });
    });
  });

  it('handles TICKET_012 early retry, TICKET_013 late walk-in offer, and CHECKIN_005 expired retry', async () => {
    const user = userEvent.setup();
    mockedCheckIn
      .mockRejectedValueOnce(
        makeApiError(400, 'TICKET_012', 'Chưa đến thời điểm check-in.', {
          meta: {
            slotStart: '09:00:00',
            earliestCheckInAt: '08:45:00',
          },
        })
      )
      .mockRejectedValueOnce(
        makeApiError(400, 'TICKET_013', 'Lịch hẹn đã quá khung giờ.', {
          meta: { serviceId: 'svc-2' },
        })
      )
      .mockRejectedValueOnce(makeApiError(400, 'CHECKIN_005', 'Mã QR điểm tiếp đón đã hết hạn.'))
      .mockResolvedValueOnce(makeTicket());
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    const appointmentInput = screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn');

    await user.type(appointmentInput, 'APT-20261220-0001');
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    const early = await screen.findByText('Chưa đến giờ check-in');
    expect(early).toBeInTheDocument();
    expect(screen.getByText('Giờ hẹn: 09:00:00')).toBeInTheDocument();
    expect(screen.getByText('Thời điểm check-in sớm nhất: 08:45:00')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(mockedCheckIn).toHaveBeenCalledTimes(2);
    });

    const latePanel = await screen.findByText('Đã quá khung giờ check-in');
    expect(latePanel).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(screen.getByRole('tab', { name: 'Khách vãng lai' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-2');

    await user.click(screen.getByRole('tab', { name: 'Lịch hẹn' }));
    await user.type(appointmentInput, 'APT-20261220-0001');
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    expect(await screen.findByText('Mã QR Điểm tiếp đón đã hết hạn')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(mockedCheckIn).toHaveBeenCalledTimes(4);
    });
    expect(await screen.findByTestId('intake-issued-ticket')).toBeInTheDocument();
  });

  it('falls back to the loaded Appointment serviceId when TICKET_013 has data null or no meta serviceId', async () => {
    const user = userEvent.setup();
    mockedCheckIn.mockRejectedValueOnce(
      Object.assign(makeApiError(400, 'TICKET_013', 'Lịch hẹn đã quá khung giờ.'), {
        data: null,
      })
    );
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');

    const row = screen.getByTestId('appointment-row-APT-20261220-0002');
    await user.click(within(row).getByRole('button', { name: 'Check-in nhanh' }));
    expect(await screen.findByText('Đã quá khung giờ check-in')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(screen.getByRole('tab', { name: 'Khách vãng lai' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-2');
  });

  it('handles Appointment CHECKIN_003, field errors, and plain general failures', async () => {
    const user = userEvent.setup();
    mockedCheckIn
      .mockRejectedValueOnce(makeApiError(400, 'CHECKIN_003', 'Điểm tiếp đón đang tạm ngưng.'))
      .mockRejectedValueOnce(
        makeApiError(400, 'SYS_002', 'Dữ liệu không hợp lệ.', {
          fieldErrors: { appointmentId: 'Mã lịch hẹn không hợp lệ.' },
        })
      )
      .mockRejectedValueOnce(
        makeApiError(500, 'SYS_001', 'Chuyên viên quầy đang bận.', {
          fieldErrors: {},
        })
      )
      .mockRejectedValueOnce(new Error('Chuyên viên lỗi hệ thống'));
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    const appointmentInput = screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn');

    const callsBeforePointsRefresh = mockedFetchPoints.mock.calls.length;
    await user.type(appointmentInput, 'APT-1');
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    expect(await screen.findByText('Điểm tiếp đón đang tạm ngưng')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tải lại Điểm tiếp đón' }));
    await waitFor(() => {
      expect(mockedFetchPoints.mock.calls.length).toBeGreaterThan(callsBeforePointsRefresh);
    });

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    expect(await screen.findByText('Mã lịch hẹn không hợp lệ.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    expect(await screen.findByTestId('appointment-general-error')).toHaveTextContent(
      'Điểm phục vụ quầy đang bận.'
    );
    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    const general = await screen.findByTestId('appointment-general-error');
    expect(general).toHaveTextContent('Điểm phục vụ lỗi hệ thống');
    expect(general).not.toHaveTextContent('chuyên viên');
  });

  it('renders a domain-specific alert card for Appointment check-in rule rejections', async () => {
    const user = userEvent.setup();
    mockedCheckIn
      .mockRejectedValueOnce(
        makeApiError(
          400,
          'SERVICE_MISMATCH_WITH_RECEPTION',
          'Dịch vụ đã chọn không khớp với Điểm tiếp đón. Vui lòng chọn dịch vụ gắn với Điểm tiếp đón.'
        )
      )
      .mockRejectedValueOnce(
        makeApiError(
          404,
          'APPT_001',
          'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn hoặc mã QR lịch hẹn.'
        )
      )
      .mockRejectedValueOnce(
        makeApiError(
          400,
          'APPT_013',
          'Lịch hẹn hiện tại không ở trạng thái cho phép check-in. Vui lòng kiểm tra lại trạng thái lịch hẹn.'
        )
      )
      .mockRejectedValueOnce(
        makeApiError(
          409,
          'CHECKIN_009',
          'Lịch hẹn chỉ có thể check-in trong khung giờ mở tiếp nhận.',
          {
            meta: {
              slotStart: '10:00:00',
              earliestCheckInAt: '09:45:00',
            },
          }
        )
      );
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    const appointmentInput = screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn');
    await user.type(appointmentInput, 'APT-20261220-0001');

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    let ruleAlert = await screen.findByTestId('appointment-rule-error');
    expect(ruleAlert).toHaveAttribute('role', 'alert');
    expect(ruleAlert).toHaveAttribute('data-appointment-recovery', 'rule_error');
    expect(ruleAlert).toHaveTextContent('Không thể check-in lịch hẹn');
    expect(ruleAlert).toHaveTextContent('Dịch vụ đã chọn không khớp với Điểm tiếp đón.');
    expect(screen.queryByTestId('appointment-general-error')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    ruleAlert = await screen.findByTestId('appointment-rule-error');
    expect(ruleAlert).toHaveTextContent('Không tìm thấy lịch hẹn phù hợp.');

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    ruleAlert = await screen.findByTestId('appointment-rule-error');
    expect(ruleAlert).toHaveTextContent('Lịch hẹn hiện tại không ở trạng thái cho phép check-in.');

    await user.click(screen.getByRole('button', { name: 'Check-in lịch hẹn' }));
    ruleAlert = await screen.findByTestId('appointment-rule-error');
    expect(ruleAlert).toHaveTextContent(
      'Lịch hẹn chỉ có thể check-in trong khung giờ mở tiếp nhận.'
    );
    expect(ruleAlert).toHaveTextContent('Giờ hẹn: 10:00:00');
    expect(ruleAlert).toHaveTextContent('Thời điểm check-in sớm nhất: 09:45:00');
  });

  it('validates Walk-in Service, strict 10-digit phone, placeholder, and companion-phone guidance before issuing', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));

    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(await screen.findByText('Vui lòng chọn dịch vụ.')).toBeInTheDocument();
    expect(mockedIssueWalkIn).not.toHaveBeenCalled();

    await user.selectOptions(screen.getByLabelText('Dịch vụ'), 'svc-1');
    const phoneInput = screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(
      await screen.findByText('Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')
    ).toBeInTheDocument();

    await user.type(phoneInput, '123');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(screen.getByText('Vui lòng nhập số điện thoại gồm đúng 10 chữ số.')).toBeInTheDocument();

    await user.clear(phoneInput);
    await user.type(phoneInput, '0000000000');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(
      await screen.findByText(
        'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Không có số điện thoại?' }));
    const guidance = document.querySelector('[data-phoneless-guidance="true"]');
    expect(guidance).toHaveTextContent(
      'Hiện chưa hỗ trợ cấp phiếu vãng lai không có số điện thoại'
    );
    expect(guidance).toHaveTextContent('0000000000');
    await user.click(screen.getByRole('button', { name: 'Dùng số của người đi cùng' }));
    expect(document.querySelector('[data-phoneless-guidance="true"]')).not.toBeInTheDocument();
    expect(phoneInput).toHaveFocus();

    await user.clear(phoneInput);
    await user.type(phoneInput, '0901234567');
    await user.type(screen.getByLabelText('Họ và tên (không bắt buộc)'), 'Nguyễn Văn A');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await waitFor(() => {
      expect(mockedIssueWalkIn).toHaveBeenCalledWith({
        receptionPointId: 'rp-1',
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        customerName: 'Nguyễn Văn A',
      });
    });
    const notice = await screen.findByTestId('intake-issued-ticket');
    expect(notice).toHaveTextContent('Đã phát hành phiếu vãng lai');
    expect(notice).toHaveTextContent('B-002');
    expect(phoneInput).toHaveValue('');
  });

  it('handles Walk-in TICKET_015 filtered recovery link and CHECKIN_005 retry', async () => {
    const user = userEvent.setup();
    mockedIssueWalkIn
      .mockRejectedValueOnce(makeApiError(400, 'CHECKIN_005', 'Mã QR điểm tiếp đón đã hết hạn.'))
      .mockResolvedValueOnce(
        makeTicket({ id: 't-2', ticketCode: 'B-002', customerType: 'WALK_IN' })
      )
      .mockRejectedValueOnce(
        makeApiError(409, 'TICKET_015', 'Số điện thoại này đã có phiếu đang hoạt động.')
      );
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));
    await user.selectOptions(screen.getByLabelText('Dịch vụ'), 'svc-1');
    const phoneInput = screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)');
    await user.type(phoneInput, '0901234567');

    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    expect(await screen.findByText('Mã QR Điểm tiếp đón đã hết hạn')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTestId('intake-issued-ticket')).toHaveTextContent('B-002');

    await user.type(phoneInput, '0912345678');
    await user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    const duplicate = await screen.findByText('Số điện thoại đã có phiếu đang hoạt động');
    expect(duplicate).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Mở phiếu đang hoạt động' });
    expect(link).toHaveAttribute(
      'href',
      '/pk-alpha/tickets/recover?customerPhone=0912345678&serviceId=svc-1'
    );
    expect(screen.queryByText('TICKET_015')).not.toBeInTheDocument();
  });

  it('handles Walk-in TICKET_011, CHECKIN_003, field errors, and general failures', async () => {
    const user = userEvent.setup();
    mockedIssueWalkIn
      .mockRejectedValueOnce(
        makeApiError(400, 'TICKET_011', 'Hiện chưa thể lấy số trực tiếp cho dịch vụ này.')
      )
      .mockRejectedValueOnce(makeApiError(400, 'CHECKIN_003', 'Điểm tiếp đón hiện đang tạm ngưng.'))
      .mockRejectedValueOnce(
        makeApiError(400, 'SYS_002', 'Sai số điện thoại.', {
          fieldErrors: { customerPhone: 'Số điện thoại không hợp lệ.' },
        })
      )
      .mockRejectedValueOnce(
        makeApiError(400, 'SYS_002', 'Sai dịch vụ.', {
          fieldErrors: { serviceId: 'Dịch vụ không hợp lệ.' },
        })
      )
      .mockRejectedValueOnce(makeApiError(500, 'SYS_001', 'Chuyên viên quầy đang bận.'));
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    await user.click(screen.getByRole('tab', { name: 'Khách vãng lai' }));
    await user.selectOptions(screen.getByLabelText('Dịch vụ'), 'svc-1');
    await user.type(screen.getByLabelText('Số điện thoại (bắt buộc, 10 chữ số)'), '0901234567');
    const submit = () => user.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));

    await submit();
    const capacity = await screen.findByText('Hiện chưa thể lấy số trực tiếp');
    expect(capacity.closest('[data-walkin-recovery="capacity_full"]')).not.toBeNull();
    expect(screen.queryByText('TICKET_011')).not.toBeInTheDocument();

    await submit();
    expect(await screen.findByText('Điểm tiếp đón đang tạm ngưng')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tải lại Điểm tiếp đón' }));

    await submit();
    expect(await screen.findByText('Số điện thoại không hợp lệ.')).toBeInTheDocument();

    await submit();
    expect(await screen.findByText('Dịch vụ không hợp lệ.')).toBeInTheDocument();

    await submit();
    const general = await screen.findByTestId('walkin-general-error');
    expect(general).toHaveTextContent('Điểm phục vụ quầy đang bận.');
    expect(general).not.toHaveTextContent('chuyên viên');
  });

  it('filters today’s Appointments through URL state and disables actions for non-confirmed rows', async () => {
    const onUrlUpdate = jest.fn();
    const user = userEvent.setup();
    renderScreen({}, { onUrlUpdate });
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');

    expect(screen.queryByTestId('appointment-row-APT-20261221-0001')).not.toBeInTheDocument();
    const cancelledRow = screen.getByTestId('appointment-row-APT-20261220-0003');
    const blockedCancelButton = within(cancelledRow).getByRole('button', { name: 'Hủy lịch hẹn' });
    const blockedRescheduleButton = within(cancelledRow).getByRole('button', {
      name: 'Đổi khung giờ',
    });
    for (const blockedButton of [blockedCancelButton, blockedRescheduleButton]) {
      expect(blockedButton).not.toBeDisabled();
      expect(blockedButton).toHaveAttribute('aria-disabled', 'true');
      expect(blockedButton).not.toHaveAttribute('title');
      expect(blockedButton).not.toHaveAttribute('aria-describedby');
      act(() => {
        blockedButton.focus();
      });
      expect(blockedButton).toHaveFocus();
      const tooltipEl = await screen.findByRole('tooltip');
      expect(tooltipEl).toHaveTextContent(
        'Chỉ lịch hẹn đã xác nhận mới có thể hủy hoặc đổi khung giờ.'
      );
      expect(blockedButton).toHaveAttribute('aria-describedby', tooltipEl.id);
      await user.click(blockedButton);
      await user.keyboard('{Enter}');
    }
    expect(
      within(cancelledRow).queryByLabelText('Lý do hủy (không bắt buộc)')
    ).not.toBeInTheDocument();
    expect(mockedCancel).not.toHaveBeenCalled();
    expect(mockedFetchSlots).not.toHaveBeenCalled();

    await user.type(
      screen.getByLabelText('Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ'),
      'nguyễn'
    );
    await waitFor(() => {
      expect(screen.queryByTestId('appointment-row-APT-20261220-0002')).not.toBeInTheDocument();
    });
    expect(screen.getByTestId('appointment-row-APT-20261220-0001')).toBeInTheDocument();
    expect(onUrlUpdate).toHaveBeenCalled();

    await user.clear(
      screen.getByLabelText('Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ')
    );
    await user.type(
      screen.getByLabelText('Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ'),
      'zzz'
    );
    const filteredEmpty = await screen.findByTestId('appointments-filtered-empty');
    expect(filteredEmpty).toHaveAttribute('role', 'status');
    await user.clear(
      screen.getByLabelText('Tìm theo mã lịch hẹn, tên, số điện thoại hoặc dịch vụ')
    );

    await user.selectOptions(screen.getByLabelText('Trạng thái lịch hẹn'), 'CANCELLED');
    await waitFor(() => {
      expect(screen.getByTestId('appointment-row-APT-20261220-0003')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('appointment-row-APT-20261220-0001')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Trạng thái lịch hẹn'), 'ALL');
  });

  it('exposes role="status" on the empty today appointments state', async () => {
    mockedFetchAppointments.mockResolvedValue({ appointments: [], tenantTimeZone: 'UTC' });
    renderScreen();
    const emptyState = await screen.findByTestId('appointments-empty');
    expect(emptyState).toHaveAttribute('role', 'status');
  });

  it('wires tenantTimeZone into CounterAppointmentLookupList across Asia/Ho_Chi_Minh, UTC, and America/Los_Angeles', async () => {
    // 2026-12-24T18:36:00Z is:
    // - 2026-12-25 01:36 in Asia/Ho_Chi_Minh (+07:00)
    // - 2026-12-24 18:36 in UTC
    // - 2026-12-24 10:36 in America/Los_Angeles (-08:00)
    const dateNowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-24T18:36:00Z'));
    const fixtureAppointments = [
      makeAppointment({
        id: 'apt-dec25',
        appointmentCode: 'APT-20261225-0001',
        workDate: '2026-12-25',
        customerName: 'Trần Sáng Sớm',
      }),
      makeAppointment({
        id: 'apt-dec24',
        appointmentCode: 'APT-20261224-0001',
        workDate: '2026-12-24',
        customerName: 'Nguyễn Hôm Nay',
      }),
    ];
    try {
      mockedFetchAppointments.mockResolvedValueOnce({
        appointments: fixtureAppointments,
        tenantTimeZone: 'Asia/Ho_Chi_Minh',
      });
      const ictView = renderScreen();
      expect(await screen.findByTestId('appointment-row-APT-20261225-0001')).toBeInTheDocument();
      expect(screen.queryByTestId('appointment-row-APT-20261224-0001')).not.toBeInTheDocument();
      ictView.unmount();

      mockedFetchAppointments.mockResolvedValueOnce({
        appointments: fixtureAppointments,
        tenantTimeZone: 'UTC',
      });
      const utcView = renderScreen();
      expect(await screen.findByTestId('appointment-row-APT-20261224-0001')).toBeInTheDocument();
      expect(screen.queryByTestId('appointment-row-APT-20261225-0001')).not.toBeInTheDocument();
      utcView.unmount();

      mockedFetchAppointments.mockResolvedValueOnce({
        appointments: fixtureAppointments,
        tenantTimeZone: 'America/Los_Angeles',
      });
      const laView = renderScreen();
      expect(await screen.findByTestId('appointment-row-APT-20261224-0001')).toBeInTheDocument();
      expect(screen.queryByTestId('appointment-row-APT-20261225-0001')).not.toBeInTheDocument();
      laView.unmount();
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it('checks in an Appointment row with one click under the selected Reception Point', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');

    const row = screen.getByTestId('appointment-row-APT-20261220-0001');
    await user.click(within(row).getByRole('button', { name: 'Check-in nhanh' }));
    await waitFor(() => {
      expect(mockedCheckIn).toHaveBeenCalledWith({
        receptionPointId: 'rp-1',
        appointmentId: 'apt-1',
      });
    });
    expect(await screen.findByTestId('intake-issued-ticket')).toHaveTextContent('A-001');
    expect(screen.queryByTestId('appointment-general-error')).not.toBeInTheDocument();
  });

  it('cancels Appointments with staff bypass and reports success and failure feedback', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();
    const row = screen.getByTestId('appointment-row-APT-20261220-0001');

    const cancelButton = within(row).getByRole('button', { name: 'Hủy lịch hẹn' });
    expect(cancelButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(cancelButton);
    expect(cancelButton).toHaveAttribute('aria-expanded', 'true');
    const textarea = within(row).getByLabelText('Lý do hủy (không bắt buộc)');
    await user.type(textarea, 'Khách bận');
    await user.click(within(row).getByRole('button', { name: 'Đóng' }));
    expect(cancelButton).toHaveAttribute('aria-expanded', 'false');
    expect(within(row).queryByLabelText('Lý do hủy (không bắt buộc)')).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Hủy lịch hẹn' }));
    await user.type(within(row).getByLabelText('Lý do hủy (không bắt buộc)'), 'Khách bận');
    await user.click(within(row).getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() => {
      expect(mockedCancel).toHaveBeenCalledWith('apt-1', { cancellationReason: 'Khách bận' });
    });
    expect(await screen.findByTestId('row-feedback-apt-1')).toHaveTextContent(
      'Đã hủy lịch hẹn APT-20261220-0001.'
    );
    expect(within(row).getByText('Đã hủy')).toBeInTheDocument();

    mockedCancel.mockRejectedValueOnce(new Error('Không thể hủy lịch hẹn. Vui lòng thử lại.'));
    const row2 = screen.getByTestId('appointment-row-APT-20261220-0002');
    await user.click(within(row2).getByRole('button', { name: 'Hủy lịch hẹn' }));
    await user.click(within(row2).getByRole('button', { name: 'Xác nhận hủy' }));
    const feedback = await screen.findByTestId('row-feedback-apt-2');
    expect(feedback).toHaveTextContent('Không thể hủy lịch hẹn. Vui lòng thử lại.');
    expect(feedback).toHaveAttribute('role', 'alert');
  });

  it('reschedules Appointments with available slots and handles slot load errors and empty slots', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitForRows();
    const row = screen.getByTestId('appointment-row-APT-20261220-0001');

    const rescheduleButton = within(row).getByRole('button', { name: 'Đổi khung giờ' });
    expect(rescheduleButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(rescheduleButton);
    expect(rescheduleButton).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => {
      expect(mockedFetchSlots).toHaveBeenCalledWith(
        'pk-alpha',
        'svc-1',
        TODAY,
        expect.any(AbortSignal)
      );
    });
    const slotSelect = await within(row).findByLabelText('Chọn khung giờ mới');
    await user.selectOptions(slotSelect, 'slot-1');
    await user.click(within(row).getByRole('button', { name: 'Xác nhận đổi khung giờ' }));
    await waitFor(() => {
      expect(mockedReschedule).toHaveBeenCalledWith('apt-1', { newSlotId: 'slot-1' });
    });
    expect(await screen.findByTestId('row-feedback-apt-1')).toHaveTextContent(
      'Đã đổi khung giờ lịch hẹn APT-20261220-0001.'
    );

    mockedFetchSlots.mockRejectedValueOnce(
      new Error('Không thể tải khung giờ trống. Vui lòng thử lại.')
    );
    const row2 = screen.getByTestId('appointment-row-APT-20261220-0002');
    await user.click(within(row2).getByRole('button', { name: 'Đổi khung giờ' }));
    expect(
      await within(row2).findByText('Không thể tải khung giờ trống. Vui lòng thử lại.')
    ).toBeInTheDocument();

    mockedFetchSlots.mockResolvedValueOnce([]);
    await user.click(within(row2).getByRole('button', { name: 'Thử lại' }));
    expect(
      await within(row2).findByText('Không có khung giờ trống cho ngày này.')
    ).toBeInTheDocument();
    await user.click(within(row2).getByRole('button', { name: 'Đóng' }));

    const missingRow = screen.getByTestId('appointment-row-APT-20261220-0004');
    await user.click(within(missingRow).getByRole('button', { name: 'Đổi khung giờ' }));
    expect(
      await within(missingRow).findByText(
        'Lịch hẹn thiếu thông tin dịch vụ hoặc ngày để tìm khung giờ mới.'
      )
    ).toBeInTheDocument();

    mockedFetchSlots.mockResolvedValueOnce([makeSlot()]);
    await user.click(within(row2).getByRole('button', { name: 'Đổi khung giờ' }));
    await user.selectOptions(await within(row2).findByLabelText('Chọn khung giờ mới'), 'slot-1');
    mockedReschedule.mockRejectedValueOnce(new Error('Đổi khung giờ thất bại.'));
    await user.click(within(row2).getByRole('button', { name: 'Xác nhận đổi khung giờ' }));
    const row2Feedback = await screen.findByTestId('row-feedback-apt-2');
    expect(row2Feedback).toHaveTextContent('Đổi khung giờ thất bại.');
    expect(row2Feedback).toHaveAttribute('role', 'alert');
  });

  it('aborts stale reschedule slot requests on re-open and row close and ignores late results', async () => {
    const user = userEvent.setup();
    let resolveFirst: (slots: TimeSlot[]) => void = () => {};
    const firstRequest = new Promise<TimeSlot[]>((resolve) => {
      resolveFirst = resolve;
    });
    const secondSlot = makeSlot({
      id: 'slot-2',
      slotStart: '10:00:00',
      slotEnd: '10:30:00',
    });
    mockedFetchSlots.mockReturnValueOnce(firstRequest).mockResolvedValueOnce([secondSlot]);
    renderScreen();
    await waitForRows();

    const row1 = screen.getByTestId('appointment-row-APT-20261220-0001');
    const row2 = screen.getByTestId('appointment-row-APT-20261220-0002');
    await user.click(within(row1).getByRole('button', { name: 'Đổi khung giờ' }));
    const firstSignal = mockedFetchSlots.mock.calls[0]?.[3];
    expect(firstSignal?.aborted).toBe(false);

    await user.click(within(row2).getByRole('button', { name: 'Đổi khung giờ' }));
    expect(firstSignal?.aborted).toBe(true);
    const secondSelect = await within(row2).findByLabelText('Chọn khung giờ mới');
    expect(
      within(secondSelect).getByRole('option', { name: '10:00:00 - 10:30:00' })
    ).toBeInTheDocument();

    await act(async () => {
      resolveFirst([makeSlot({ id: 'slot-stale', slotStart: '08:00:00', slotEnd: '08:30:00' })]);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(row2).queryByRole('option', { name: /08:00/ })).not.toBeInTheDocument();

    let resolveClosed: (slots: TimeSlot[]) => void = () => {};
    mockedFetchSlots.mockReturnValueOnce(
      new Promise<TimeSlot[]>((resolve) => {
        resolveClosed = resolve;
      })
    );
    await user.click(within(row1).getByRole('button', { name: 'Đổi khung giờ' }));
    const closedSignal = mockedFetchSlots.mock.calls.at(-1)?.[3];
    expect(closedSignal?.aborted).toBe(false);
    await user.click(within(row1).getByRole('button', { name: 'Đóng' }));
    expect(closedSignal?.aborted).toBe(true);

    await act(async () => {
      resolveClosed([makeSlot({ id: 'slot-closed', slotStart: '11:00:00', slotEnd: '11:30:00' })]);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(within(row1).queryByLabelText('Chọn khung giờ mới')).not.toBeInTheDocument();
  });

  it('aborts an in-flight reschedule slot request on unmount', async () => {
    const user = userEvent.setup();
    let resolveSlots: (slots: TimeSlot[]) => void = () => {};
    mockedFetchSlots.mockReturnValueOnce(
      new Promise<TimeSlot[]>((resolve) => {
        resolveSlots = resolve;
      })
    );
    const view = renderScreen();
    await waitForRows();

    const row = screen.getByTestId('appointment-row-APT-20261220-0001');
    await user.click(within(row).getByRole('button', { name: 'Đổi khung giờ' }));
    const signal = mockedFetchSlots.mock.calls.at(-1)?.[3];
    expect(signal?.aborted).toBe(false);

    view.unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      resolveSlots([makeSlot()]);
      await Promise.resolve();
    });
  });

  it('renders loading, service errors, points errors, appointments errors, and recovers on retry', async () => {
    let resolvePoints: (value: CounterReceptionPoint[]) => void = () => {};
    let resolveAppointments: (value: CounterAppointmentsResult) => void = () => {};
    mockedFetchPoints.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePoints = resolve;
      })
    );
    mockedFetchAppointments.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveAppointments = resolve;
      })
    );
    mockedFetchServices.mockRejectedValueOnce(new Error('Lỗi danh mục dịch vụ.'));

    renderScreen();
    expect(await screen.findByText('Đang tải danh sách Điểm tiếp đón...')).toBeInTheDocument();
    expect(await screen.findByText('Đang tải lịch hẹn...')).toBeInTheDocument();

    resolvePoints([]);
    resolveAppointments({ appointments: [], tenantTimeZone: 'UTC' });
    await waitFor(() => {
      expect(screen.getByText('Hôm nay chưa có lịch hẹn nào.')).toBeInTheDocument();
    });
    expect(screen.getByTestId('services-error')).toHaveTextContent('Lỗi danh mục dịch vụ.');

    mockedFetchPoints.mockRejectedValueOnce(new Error('Không tải được Điểm tiếp đón.'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(await screen.findByTestId('points-error')).toHaveTextContent(
      'Không tải được Điểm tiếp đón.'
    );

    mockedFetchAppointments.mockRejectedValueOnce(new Error('Không tải được lịch hẹn.'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tải lại lịch hẹn' }));
    expect(await screen.findByTestId('appointments-error')).toHaveTextContent(
      'Không tải được lịch hẹn.'
    );

    mockedFetchAppointments.mockResolvedValueOnce({ appointments, tenantTimeZone: 'UTC' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tải lại lịch hẹn' }));
    await waitForRows();
  });

  it('renders CounterSessionExpiredCard with context-preserving relogin link on HTTP 401', async () => {
    const { CounterApiError } = await import('./counter-request');
    mockedFetchPoints.mockRejectedValueOnce(new CounterApiError('Phiên hết hạn', 401));
    mockedFetchServices.mockResolvedValueOnce([]);
    mockedFetchAppointments.mockResolvedValueOnce({ appointments: [], tenantTimeZone: 'UTC' });

    renderScreen();

    expect(await screen.findByTestId('counter-session-expired-card')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập lại' })).toHaveAttribute(
      'href',
      expect.stringContaining('/login?reason=expired&tenantCode=pk-alpha')
    );
  });

  it('provides a working retry button on non-401 services catalog error', async () => {
    const user = userEvent.setup();
    mockedFetchPoints.mockResolvedValueOnce([
      {
        id: 'rp-1',
        pointCode: 'QT-01',
        pointName: 'Quầy tiếp nhận 1',
        locationLabel: 'Tầng 1',
        serviceId: null,
        serviceCode: null,
        serviceName: null,
        qrMode: 'DYNAMIC',
        rotationSeconds: 30,
        status: 'ACTIVE',
        createdAt: null,
        updatedAt: null,
      },
    ]);
    mockedFetchServices
      .mockRejectedValueOnce(new Error('Lỗi danh mục dịch vụ.'))
      .mockResolvedValueOnce([
        {
          id: 'svc-1',
          serviceName: 'Khám tổng quát',
          serviceCode: 'KTQ',
          standardDuration: 15,
          price: null,
          status: 'ACTIVE',
          createdAt: null,
          updatedAt: null,
        },
      ]);
    mockedFetchAppointments.mockResolvedValueOnce({ appointments: [], tenantTimeZone: 'UTC' });

    renderScreen();

    const alert = await screen.findByTestId('services-error');
    expect(alert).toHaveTextContent('Lỗi danh mục dịch vụ.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(screen.queryByTestId('services-error')).not.toBeInTheDocument();
    });
    expect(mockedFetchServices).toHaveBeenCalledTimes(2);
  });

  it('clears the selected slot and refetches Time Slots when counter reschedule fails with CAL_013', async () => {
    const user = userEvent.setup();
    const freshSlot = makeSlot({
      id: 'slot-2',
      slotStart: '11:00:00',
      slotEnd: '11:30:00',
    });
    mockedFetchSlots.mockResolvedValueOnce([makeSlot()]).mockResolvedValueOnce([freshSlot]);
    mockedReschedule.mockRejectedValueOnce(
      new CounterApiError('Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.', 404, {
        errorCode: 'CAL_013',
      })
    );

    renderScreen();
    await waitForRows();

    const row = screen.getByTestId('appointment-row-APT-20261220-0001');
    await user.click(within(row).getByRole('button', { name: 'Đổi khung giờ' }));

    const slotSelect = await within(row).findByLabelText('Chọn khung giờ mới');
    await user.selectOptions(slotSelect, 'slot-1');
    expect(slotSelect).toHaveValue('slot-1');

    await user.click(within(row).getByRole('button', { name: 'Xác nhận đổi khung giờ' }));

    const feedback = await screen.findByTestId('row-feedback-apt-1');
    expect(feedback).toHaveTextContent(
      'Khung giờ này không còn khả dụng. Vui lòng chọn khung giờ khác.'
    );
    expect(feedback).toHaveAttribute('role', 'alert');

    await waitFor(() => {
      expect(mockedFetchSlots).toHaveBeenCalledTimes(2);
    });
    expect(within(row).getByLabelText('Chọn khung giờ mới')).toHaveValue('');
    expect(within(row).getByRole('option', { name: /11:00:00 - 11:30:00/ })).toBeInTheDocument();
    expect(
      within(row).queryByRole('option', { name: /10:00:00 - 10:30:00/ })
    ).not.toBeInTheDocument();
  });

  it('displays live busy and absent appointed Service Point availability on lookup and intake panels', async () => {
    const user = userEvent.setup();
    const appointedAppointments: CounterAppointment[] = [
      makeAppointment({
        id: 'apt-busy',
        appointmentCode: 'APT-20261220-0010',
        requestedProviderId: 'sp-2',
        requestedProviderName: 'Bác sĩ Minh',
      }),
      makeAppointment({
        id: 'apt-missing',
        appointmentCode: 'APT-20261220-0011',
        requestedProviderId: 'sp-9',
        requestedProviderName: 'Phòng C302',
      }),
    ];
    mockedFetchAppointments.mockResolvedValue({
      appointments: appointedAppointments,
      tenantTimeZone: 'UTC',
    });
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot({ appointments: appointedAppointments }));

    renderScreen();
    await screen.findByTestId('appointment-row-APT-20261220-0010');

    const busyBadge = await screen.findByTestId('appointment-provider-availability-apt-busy');
    expect(busyBadge).toHaveAttribute('data-availability-state', 'busy');
    expect(busyBadge).toHaveTextContent('Bác sĩ Minh: Điểm phục vụ đang bận');

    const missingBadge = screen.getByTestId('appointment-provider-availability-apt-missing');
    expect(missingBadge).toHaveAttribute('data-availability-state', 'missing');
    expect(missingBadge).toHaveTextContent('Phòng C302: Điểm phục vụ vắng mặt');

    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');
    await user.type(screen.getByLabelText('Mã lịch hẹn hoặc mã QR lịch hẹn'), 'APT-20261220-0010');

    const intakeCard = await screen.findByTestId('intake-matched-availability');
    expect(intakeCard).toHaveAttribute('data-availability-state', 'busy');
    expect(intakeCard).toHaveTextContent('Bác sĩ Minh: Điểm phục vụ đang bận');
    expect(within(intakeCard).getByRole('button', { name: 'Tiếp nhận ngay' })).toBeDisabled();
    expect(screen.getByTestId('counter-intake-screen').textContent).not.toMatch(
      /\b(Specialist|Provider)\b/i
    );
  });

  it('requires explicit customer consent before reassigning and forwards alternative or auto-route with reason', async () => {
    const user = userEvent.setup();
    const busyApt = makeAppointment({
      id: 'apt-busy',
      appointmentCode: 'APT-20261220-0010',
      requestedProviderId: 'sp-2',
      requestedProviderName: 'Bác sĩ Minh',
    });
    mockedFetchAppointments.mockResolvedValue({
      appointments: [busyApt],
      tenantTimeZone: 'UTC',
    });
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot({ appointments: [busyApt] }));
    mockedReassign.mockResolvedValueOnce(
      makeAppointment({
        ...busyApt,
        requestedProviderId: 'sp-1',
        requestedProviderName: 'Bác sĩ Lan',
      })
    );

    renderScreen();
    const row = await screen.findByTestId('appointment-row-APT-20261220-0010');
    await user.click(within(row).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

    const targetSelect = within(row).getByLabelText('Điểm phục vụ thay thế hoặc Tự động cân bằng');
    await user.selectOptions(targetSelect, 'sp-1');
    await user.click(within(row).getByRole('button', { name: 'Xác nhận chuyển Điểm phục vụ' }));

    expect(within(row).getByTestId('row-reassign-validation-apt-busy')).toHaveTextContent(
      'Vui lòng xác nhận khách hàng đã đồng ý trước khi chuyển Điểm phục vụ.'
    );
    expect(mockedReassign).not.toHaveBeenCalled();

    await user.click(within(row).getByLabelText('Khách hàng đã đồng ý chuyển Điểm phục vụ'));
    await user.type(
      within(row).getByLabelText('Lý do chuyển Điểm phục vụ (không bắt buộc)'),
      'Khách đồng ý chuyển sang bác sĩ Lan'
    );
    await user.click(within(row).getByRole('button', { name: 'Xác nhận chuyển Điểm phục vụ' }));

    await waitFor(() => {
      expect(mockedReassign).toHaveBeenCalledWith('apt-busy', {
        providerId: 'sp-1',
        reason: 'Khách đồng ý chuyển sang bác sĩ Lan',
      });
    });
    expect(await screen.findByTestId('intake-reassignment-notice')).toHaveTextContent(
      'APT-20261220-0010'
    );
  });

  it('supports atomic Immediate Intake into SERVING when appointed Service Point is idle', async () => {
    const user = userEvent.setup();
    const idleApt = makeAppointment({
      id: 'apt-idle',
      appointmentCode: 'APT-20261220-0020',
      requestedProviderId: 'sp-1',
      requestedProviderName: 'Bác sĩ Lan',
    });
    mockedFetchAppointments.mockResolvedValue({
      appointments: [idleApt],
      tenantTimeZone: 'UTC',
    });
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot({ appointments: [idleApt] }));

    renderScreen();
    await screen.findByTestId('appointment-row-APT-20261220-0020');
    await user.selectOptions(screen.getByLabelText('Điểm tiếp đón'), 'rp-1');

    const row = screen.getByTestId('appointment-row-APT-20261220-0020');
    const immediateButton = within(row).getByRole('button', { name: 'Tiếp nhận ngay' });
    await waitFor(() => {
      expect(immediateButton).not.toHaveAttribute('aria-disabled', 'true');
    });
    await user.click(immediateButton);

    await waitFor(() => {
      expect(mockedImmediateIntake).toHaveBeenCalledWith({
        appointmentId: 'apt-idle',
        receptionPointId: 'rp-1',
        providerId: 'sp-1',
      });
    });
    const issued = await screen.findByTestId('intake-issued-ticket');
    expect(issued).toHaveTextContent('Đã tiếp nhận ngay vào phục vụ');
    expect(issued).toHaveTextContent('A-099');
    expect(issued).toHaveTextContent('Đang phục vụ');
  });

  it('handles concurrent conflict on reassignment with banner and snapshot refresh without wiping form state', async () => {
    const user = userEvent.setup();
    const busyApt = makeAppointment({
      id: 'apt-conflict',
      appointmentCode: 'APT-20261220-0030',
      requestedProviderId: 'sp-2',
      requestedProviderName: 'Bác sĩ Minh',
    });
    mockedFetchAppointments.mockResolvedValue({
      appointments: [busyApt],
      tenantTimeZone: 'UTC',
    });
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot({ appointments: [busyApt] }));
    mockedReassign.mockRejectedValueOnce(
      makeApiError(409, 'QUEUE_010', 'Điểm phục vụ vừa được gán cho khách khác.')
    );

    renderScreen();
    const row = await screen.findByTestId('appointment-row-APT-20261220-0030');
    await user.click(within(row).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

    const targetSelect = within(row).getByLabelText('Điểm phục vụ thay thế hoặc Tự động cân bằng');
    const consentBox = within(row).getByLabelText('Khách hàng đã đồng ý chuyển Điểm phục vụ');
    const reasonInput = within(row).getByLabelText('Lý do chuyển Điểm phục vụ (không bắt buộc)');

    await user.selectOptions(targetSelect, '__auto__');
    await user.click(consentBox);
    await user.type(reasonInput, 'Khách vội');
    await user.click(within(row).getByRole('button', { name: 'Xác nhận chuyển Điểm phục vụ' }));

    const banner = await screen.findByTestId('intake-conflict-banner');
    expect(banner).toHaveTextContent('Điểm phục vụ vừa được gán cho khách khác.');
    expect(within(row).queryByTestId('row-reassign-error-apt-conflict')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
    expect(targetSelect).toHaveValue('__auto__');
    expect(consentBox).toBeChecked();
    expect(reasonInput).toHaveValue('Khách vội');
  });

  it('fetches Service Point workloads per distinct serviceId so availability does not rely on the unscoped board', async () => {
    const svc1Apt = makeAppointment({
      id: 'apt-svc1',
      appointmentCode: 'APT-20261220-0041',
      serviceId: 'svc-1',
      requestedProviderId: 'sp-1',
      requestedProviderName: 'Bác sĩ Lan',
    });
    const svc2Apt = makeAppointment({
      id: 'apt-svc2',
      appointmentCode: 'APT-20261220-0042',
      serviceId: 'svc-2',
      serviceName: 'Tư vấn',
      requestedProviderId: 'sp-2',
      requestedProviderName: 'Bác sĩ Minh',
    });
    mockedFetchAppointments.mockResolvedValue({
      appointments: [svc1Apt, svc2Apt],
      tenantTimeZone: 'UTC',
    });
    mockedFetchSnapshot.mockImplementation(async (serviceId) => {
      if (serviceId === 'svc-1') {
        return makeSnapshot({
          board: {
            workDate: TODAY,
            serviceId: 'svc-1',
            waitingTickets: [],
            callingTickets: [],
            servingTickets: [],
            completedTickets: [],
            servicePoints: [
              {
                staffId: 'sp-1',
                staffCode: 'SP-01',
                fullName: 'Bác sĩ Lan',
                busyServingCount: 0,
                servedCountToday: 1,
                available: true,
              },
            ],
          },
          appointments: [svc1Apt, svc2Apt],
        });
      }
      if (serviceId === 'svc-2') {
        return makeSnapshot({
          board: {
            workDate: TODAY,
            serviceId: 'svc-2',
            waitingTickets: [],
            callingTickets: [],
            servingTickets: [],
            completedTickets: [],
            servicePoints: [
              {
                staffId: 'sp-2',
                staffCode: 'SP-02',
                fullName: 'Bác sĩ Minh',
                busyServingCount: 1,
                servedCountToday: 2,
                available: false,
              },
            ],
          },
          appointments: [svc1Apt, svc2Apt],
        });
      }
      return makeSnapshot({
        board: {
          workDate: TODAY,
          serviceId: null,
          waitingTickets: [],
          callingTickets: [],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [],
        },
        appointments: [svc1Apt, svc2Apt],
      });
    });

    renderScreen();

    const badge1 = await screen.findByTestId('appointment-provider-availability-apt-svc1');
    const badge2 = await screen.findByTestId('appointment-provider-availability-apt-svc2');
    await waitFor(() => {
      expect(badge1).toHaveAttribute('data-availability-state', 'available');
      expect(badge2).toHaveAttribute('data-availability-state', 'busy');
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledWith(null, expect.anything());
    expect(mockedFetchSnapshot).toHaveBeenCalledWith('svc-1', expect.anything());
    expect(mockedFetchSnapshot).toHaveBeenCalledWith('svc-2', expect.anything());
  });

  it('marks a previously selected reassignment target as stale after snapshot refresh removes it', async () => {
    const user = userEvent.setup();
    const busyApt = makeAppointment({
      id: 'apt-stale',
      appointmentCode: 'APT-20261220-0050',
      requestedProviderId: 'sp-2',
      requestedProviderName: 'Bác sĩ Minh',
    });
    mockedFetchAppointments.mockResolvedValue({
      appointments: [busyApt],
      tenantTimeZone: 'UTC',
    });
    let sp1Available = true;
    mockedFetchSnapshot.mockImplementation(async (serviceId) => {
      if (serviceId === 'svc-1') {
        return makeSnapshot({
          board: {
            workDate: TODAY,
            serviceId: 'svc-1',
            waitingTickets: [],
            callingTickets: [],
            servingTickets: [],
            completedTickets: [],
            servicePoints: [
              {
                staffId: 'sp-1',
                staffCode: 'SP-01',
                fullName: 'Bác sĩ Lan',
                busyServingCount: sp1Available ? 0 : 1,
                servedCountToday: 1,
                available: sp1Available,
              },
              {
                staffId: 'sp-2',
                staffCode: 'SP-02',
                fullName: 'Bác sĩ Minh',
                busyServingCount: 1,
                servedCountToday: 2,
                available: false,
              },
            ],
          },
          appointments: [busyApt],
        });
      }
      return makeSnapshot({ appointments: [busyApt] });
    });
    mockedReassign.mockImplementationOnce(async () => {
      sp1Available = false;
      throw makeApiError(409, 'QUEUE_010', 'Điểm phục vụ vừa trở nên bận.');
    });

    renderScreen();
    const row = await screen.findByTestId('appointment-row-APT-20261220-0050');
    await user.click(within(row).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

    const targetSelect = within(row).getByLabelText('Điểm phục vụ thay thế hoặc Tự động cân bằng');
    await user.selectOptions(targetSelect, 'sp-1');
    await user.click(within(row).getByLabelText('Khách hàng đã đồng ý chuyển Điểm phục vụ'));
    await user.click(within(row).getByRole('button', { name: 'Xác nhận chuyển Điểm phục vụ' }));

    await waitFor(() => {
      expect(targetSelect).toHaveAttribute('aria-invalid', 'true');
    });
    const staleAlert = within(row).getByTestId('row-reassign-target-stale-apt-stale');
    expect(targetSelect).toHaveAttribute('aria-describedby', staleAlert.id);
    expect(
      within(row).getByRole('button', { name: 'Xác nhận chuyển Điểm phục vụ' })
    ).toBeDisabled();
  });
});
