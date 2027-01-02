import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { TooltipProvider } from '@/components/ui/tooltip';

import {
  callNextTicket,
  completeTicket,
  fetchCounterServices,
  fetchCounterSnapshot,
  immediateIntakeTicket,
  markTicketNoShow,
  reassignTicketServicePoint,
  recallTicket,
  serveTicket,
} from './counter-api';
import { CounterConsole, type CounterConsoleProps } from './counter-console';
import {
  COUNTER_CALL_LABELS_STORAGE_KEY,
  COUNTER_CLAIM_STORAGE_KEY,
  COUNTER_SERVICE_STORAGE_KEY,
  readCounterLocalClaim,
  readCounterShortcutsEnabled,
  readRecentCallLabels,
  readRememberedCounterService,
  writeCounterLocalClaim,
  writeCounterShortcutsEnabled,
  writeRememberedCounterService,
} from './counter-queue-storage';
import type {
  CounterAppointment,
  CounterBoardTicket,
  CounterService,
  CounterSnapshot,
  CounterServicePointLoad,
  CounterTicket,
} from './counter-snapshot.schema';

jest.mock('./counter-api', () => ({
  fetchCounterSnapshot: jest.fn(),
  fetchCounterServices: jest.fn(),
  callNextTicket: jest.fn(),
  recallTicket: jest.fn(),
  serveTicket: jest.fn(),
  completeTicket: jest.fn(),
  markTicketNoShow: jest.fn(),
  reassignTicketServicePoint: jest.fn(),
  immediateIntakeTicket: jest.fn(),
}));

const mockedFetchSnapshot = fetchCounterSnapshot as jest.MockedFunction<
  typeof fetchCounterSnapshot
>;
const mockedFetchServices = fetchCounterServices as jest.MockedFunction<
  typeof fetchCounterServices
>;
const mockedCallNext = callNextTicket as jest.MockedFunction<typeof callNextTicket>;
const mockedRecall = recallTicket as jest.MockedFunction<typeof recallTicket>;
const mockedServe = serveTicket as jest.MockedFunction<typeof serveTicket>;
const mockedComplete = completeTicket as jest.MockedFunction<typeof completeTicket>;
const mockedNoShow = markTicketNoShow as jest.MockedFunction<typeof markTicketNoShow>;
const mockedReassign = reassignTicketServicePoint as jest.MockedFunction<
  typeof reassignTicketServicePoint
>;
const mockedImmediateIntake = immediateIntakeTicket as jest.MockedFunction<
  typeof immediateIntakeTicket
>;

const services: CounterService[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'svc-2',
    serviceCode: 'SVC-0002',
    serviceName: 'Tư vấn',
    standardDuration: 30,
    price: 250000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
  {
    id: 'svc-inactive',
    serviceCode: 'SVC-0003',
    serviceName: 'Dịch vụ cũ',
    standardDuration: 15,
    price: 100000,
    status: 'INACTIVE',
    createdAt: null,
    updatedAt: null,
  },
];

function makeTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    priorityScore: 5,
    waitingMinutes: 4,
    recallCount: 0,
    version: 2,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    callEligible: null,
    callIneligibilityReason: null,
    ...overrides,
  };
}

function makeTicketResponse(overrides: Partial<CounterTicket> = {}): CounterTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    workDate: '2026-12-20',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentId: null,
    appointmentCode: null,
    receptionPointId: null,
    receptionPointName: null,
    counterStaffId: 'cs-1',
    counterStaffName: 'Lê Minh',
    counterLabel: 'Quầy 02',
    providerId: null,
    providerName: null,
    recallCount: 0,
    version: 2,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'CALLING',
    currentServingNumber: null,
    queuePosition: null,
    peopleAheadCount: null,
    estimatedWaitMinutes: null,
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

function makeAppointment(overrides: Partial<CounterAppointment> = {}): CounterAppointment {
  return {
    id: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    tenantCode: 'pk-alpha',
    tenantName: 'Cơ sở Alpha',
    userId: 'cust-1',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    slotId: 'slot-1',
    workDate: '2026-12-20',
    slotStart: '10:00:00',
    slotEnd: '10:15:00',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    customerEmail: null,
    notes: null,
    cancellationReason: null,
    requestedProviderId: 'sp-lan',
    requestedProviderCode: 'SP-01',
    requestedProviderName: 'Bác sĩ Lan',
    qrToken: null,
    status: 'CONFIRMED',
    canModify: false,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeServicePoint(
  overrides: Partial<CounterServicePointLoad> = {}
): CounterServicePointLoad {
  return {
    staffId: 'sp-lan',
    staffCode: 'SP-01',
    fullName: 'Bác sĩ Lan',
    busyServingCount: 0,
    servedCountToday: 2,
    available: true,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<CounterSnapshot> = {}): CounterSnapshot {
  return {
    board: {
      workDate: '2026-12-20',
      serviceId: 'svc-1',
      waitingTickets: [
        makeTicket({ id: 't-wait-1', ticketCode: 'D-002', customerType: 'APPOINTMENT' }),
        makeTicket({ id: 't-wait-2', ticketCode: 'D-001' }),
      ],
      callingTickets: [
        makeTicket({
          id: 't-call-1',
          ticketCode: 'B-001',
          status: 'CALLING',
          counterStaffId: 'cs-2',
          counterStaffName: 'Trần Văn B',
          counterLabel: 'Phòng 201',
          version: 4,
        }),
        makeTicket({
          id: 't-call-2',
          ticketCode: 'B-002',
          status: 'CALLING',
          counterStaffId: 'cs-1',
          counterStaffName: 'Lê Minh',
          counterLabel: 'Quầy 02',
          version: 5,
        }),
      ],
      servingTickets: [
        makeTicket({
          id: 't-serve-1',
          ticketCode: 'C-001',
          status: 'SERVING',
          counterStaffId: 'cs-1',
          counterStaffName: 'Lê Minh',
          providerName: 'Bác sĩ Lan',
          version: 7,
        }),
      ],
      completedTickets: [],
      servicePoints: [],
    },
    appointments: [],
    tickets: [],
    serverTimeUtc: '2026-12-20T10:00:00.000Z',
    tenantTimeZone: 'UTC',
    ...overrides,
  };
}

function makeApiError(status: number, errorCode: string, message: string): Error {
  return Object.assign(new Error(message), { status, errorCode });
}

let currentSnapshot: CounterSnapshot;

function setSnapshotFetcher(): void {
  mockedFetchSnapshot.mockImplementation(async (serviceId) => ({
    ...currentSnapshot,
    board: {
      ...currentSnapshot.board,
      serviceId: serviceId ?? currentSnapshot.board.serviceId,
      waitingTickets: [...currentSnapshot.board.waitingTickets],
      callingTickets: [...currentSnapshot.board.callingTickets],
      servingTickets: [...currentSnapshot.board.servingTickets],
      completedTickets: [...currentSnapshot.board.completedTickets],
    },
    appointments: [...currentSnapshot.appointments],
    tickets: [...currentSnapshot.tickets],
  }));
}

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function renderConsole(
  options: {
    searchParams?: string;
    props?: Partial<CounterConsoleProps>;
    onUrlUpdate?: (event: { queryString: string }) => void;
  } = {}
) {
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={0} disableHoverableContent={false}>
        <NuqsTestingAdapter
          searchParams={options.searchParams ?? '?serviceId=svc-1'}
          onUrlUpdate={options.onUrlUpdate}
          hasMemory
        >
          <CounterConsole tenantCode="pk-alpha" userId="user-1" {...options.props} />
        </NuqsTestingAdapter>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

describe('CounterConsole', () => {
  beforeEach(() => {
    window.localStorage.clear();
    currentSnapshot = makeSnapshot();
    mockedFetchSnapshot.mockReset();
    mockedFetchServices.mockReset();
    mockedCallNext.mockReset();
    mockedRecall.mockReset();
    mockedServe.mockReset();
    mockedComplete.mockReset();
    mockedNoShow.mockReset();
    setSnapshotFetcher();
    mockedFetchServices.mockResolvedValue(services);
    mockedCallNext.mockResolvedValue(makeTicketResponse());
    mockedRecall.mockResolvedValue(makeTicketResponse());
    mockedServe.mockResolvedValue(makeTicketResponse({ status: 'SERVING' }));
    mockedComplete.mockResolvedValue(makeTicketResponse({ status: 'COMPLETED' }));
    mockedNoShow.mockResolvedValue(makeTicketResponse({ status: 'NO_SHOW' }));
    Element.prototype.scrollIntoView = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('renders the Active Desk strip, three columns, shared countdown, and manual refresh', async () => {
    const user = userEvent.setup();
    renderConsole();

    await screen.findByTestId('calling-card-t-call-1');
    expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Quầy phục vụ')).toBeInTheDocument();
    expect(screen.getByText(/Làm mới sau \d+s/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đang gọi' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đang phục vụ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đang chờ' })).toBeInTheDocument();
    expect(screen.getByText('Trần Văn B')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    const shortcutTrigger = screen.getByRole('button', { name: 'Phím tắt' });
    await user.click(shortcutTrigger);
    const legend = screen.getByTestId('shortcut-legend');
    for (const key of ['Alt+Enter', 'Alt+R', 'Alt+S', 'Alt+C', 'Alt+N']) {
      expect(within(legend).getByText(key)).toBeInTheDocument();
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('shortcut-legend')).not.toBeInTheDocument();
    expect(shortcutTrigger).toHaveFocus();
    const spotlight = screen.getByTestId('active-ticket-spotlight');
    expect(spotlight).toHaveAttribute('data-spotlight-status', 'SERVING');
    expect(within(spotlight).getByText('C-001')).toBeInTheDocument();
    expect(within(spotlight).getByText('Điểm phục vụ: Bác sĩ Lan')).toBeInTheDocument();

    const callsBefore = mockedFetchSnapshot.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });

    expect(screen.queryByRole('button', { name: /Bỏ qua/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chuyển giao/i })).not.toBeInTheDocument();
  });

  it('restores a remembered ACTIVE Service into ?serviceId= through nuqs', async () => {
    writeRememberedCounterService('pk-alpha', 'user-1', 'svc-2');
    const onUrlUpdate = jest.fn();
    renderConsole({ searchParams: '', onUrlUpdate });

    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-2');
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot).toHaveBeenCalledWith('svc-2', expect.any(AbortSignal));
    });
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('serviceId=svc-2');
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBe('svc-2');
  });

  it('never defaults to the first ACTIVE Service and keeps call-next disabled until selected', async () => {
    const onUrlUpdate = jest.fn();
    renderConsole({ searchParams: '', onUrlUpdate });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    });
    expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Dịch vụ cũ' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).toBeDisabled();
    expect(
      screen.getByText('Chọn dịch vụ đang phụ trách để gọi số tiếp theo.')
    ).toBeInTheDocument();
    expect(onUrlUpdate).not.toHaveBeenCalled();
    expect(mockedFetchSnapshot).not.toHaveBeenCalledWith('svc-1', expect.anything());
  });

  it('ignores a remembered INACTIVE Service and requires explicit selection', async () => {
    writeRememberedCounterService('pk-alpha', 'user-1', 'svc-inactive');
    renderConsole({ searchParams: '' });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).toBeDisabled();
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
    expect(mockedFetchSnapshot).not.toHaveBeenCalledWith('svc-inactive', expect.anything());
  });

  it('persists explicit Service selection to ?serviceId= and remembered storage', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    renderConsole({ searchParams: '', onUrlUpdate });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Tư vấn' })).toBeInTheDocument();
    });
    await user.selectOptions(screen.getByLabelText('Dịch vụ đang phụ trách'), 'svc-2');

    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('serviceId=svc-2');
    });
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBe('svc-2');
    expect(mockedFetchSnapshot).toHaveBeenCalledWith('svc-2', expect.any(AbortSignal));

    await user.selectOptions(screen.getByLabelText('Dịch vụ đang phụ trách'), '');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).toBeDisabled();
    });
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
  });

  it('focuses the Call Label input and explains when calling next with a blank label', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    expect(screen.getByLabelText('Quầy phục vụ')).toHaveFocus();
    expect(screen.getByText('Nhập quầy phục vụ trước khi gọi số')).toBeInTheDocument();
    expect(mockedCallNext).not.toHaveBeenCalled();
  });

  it('snapshots the trimmed Call Label, stores the claim and recent label, and pins the new claimed card', async () => {
    const user = userEvent.setup();
    const newTicket = makeTicket({
      id: 't-new',
      ticketCode: 'E-001',
      status: 'CALLING',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      counterLabel: 'Quầy 02',
      version: 1,
    });
    mockedCallNext.mockImplementation(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          callingTickets: [...currentSnapshot.board.callingTickets, newTicket],
        },
      });
      return makeTicketResponse({
        id: 't-new',
        ticketCode: 'E-001',
        counterStaffId: 'cs-1',
        counterLabel: 'Quầy 02',
        status: 'CALLING',
      });
    });
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.type(screen.getByLabelText('Quầy phục vụ'), '  Quầy 02  ');
    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    await waitFor(() => {
      expect(mockedCallNext).toHaveBeenCalledWith({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      });
    });
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toEqual({
      ticketId: 't-new',
      counterStaffId: 'cs-1',
    });
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 02']);
    expect(window.localStorage.getItem(COUNTER_CALL_LABELS_STORAGE_KEY)).toContain(
      'pk-alpha:user-1'
    );

    await waitFor(() => {
      expect(screen.getByTestId('calling-card-t-new')).toBeInTheDocument();
    });
    const callingCards = screen.getAllByTestId(/^calling-card-/);
    expect(callingCards[0]?.dataset.ticketId).toBe('t-new');
    expect(screen.getByTestId('calling-card-t-new')).toHaveAttribute('data-claimed', 'true');
    expect(
      within(screen.getByTestId('calling-card-t-new')).getByText('Của bạn')
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(COUNTER_CLAIM_STORAGE_KEY)).toContain('pk-alpha:user-1');
  });

  it('renders recent Call Label quick picks and applies one to the input', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      COUNTER_CALL_LABELS_STORAGE_KEY,
      JSON.stringify({ 'pk-alpha:user-1': ['Quầy 05', 'Phòng 201'] })
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    expect(screen.getByLabelText('Quầy phục vụ')).toHaveValue('Quầy 05');

    const quickPick = screen.getByRole('button', { name: 'Phòng 201' });
    await user.click(quickPick);
    expect(screen.getByLabelText('Quầy phục vụ')).toHaveValue('Phòng 201');
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Phòng 201', 'Quầy 05']);
  });

  it('restores the most recent Call Label on mount, allows immediate Call Next without diff note, and isolates by tenant:user scope', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      COUNTER_CALL_LABELS_STORAGE_KEY,
      JSON.stringify({
        'pk-alpha:user-1': ['Quầy 02', 'Phòng 201'],
        'pk-beta:user-1': ['Quầy 99'],
      })
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-2');

    expect(screen.getByLabelText('Quầy phục vụ')).toHaveValue('Quầy 02');
    expect(
      within(screen.getByTestId('calling-card-t-call-2')).queryByTestId('call-label-diff-note')
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));
    await waitFor(() => {
      expect(mockedCallNext).toHaveBeenCalledWith({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      });
    });
  });

  it('persists normalized non-empty Call Label on blur without overwriting manual clear', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(
      COUNTER_CALL_LABELS_STORAGE_KEY,
      JSON.stringify({ 'pk-alpha:user-1': ['Quầy 05'] })
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    const input = screen.getByLabelText('Quầy phục vụ');
    expect(input).toHaveValue('Quầy 05');

    await user.clear(input);
    await user.type(input, '  Quầy 08  ');
    await user.tab();
    expect(input).toHaveValue('Quầy 08');
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 08', 'Quầy 05']);

    await user.clear(input);
    await user.tab();
    expect(input).toHaveValue('');
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 08', 'Quầy 05']);

    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));
    expect(screen.getByText('Nhập quầy phục vụ trước khi gọi số')).toBeInTheDocument();
    expect(mockedCallNext).not.toHaveBeenCalled();
  });

  it('shows the inline diff note when the desk input differs from a card label', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Phòng 201');

    expect(
      within(screen.getByTestId('calling-card-t-call-1')).queryByTestId('call-label-diff-note')
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('calling-card-t-call-2')).getByTestId('call-label-diff-note')
    ).toHaveTextContent('Phòng 201');
  });

  it('sends expectedVersion and current counterLabel on recall and stores the label', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Phòng 201');
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', { name: 'Gọi lại' })
    );

    await waitFor(() => {
      expect(mockedRecall).toHaveBeenCalledWith('t-call-1', {
        expectedVersion: 4,
        counterLabel: 'Phòng 201',
      });
    });
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Phòng 201']);
  });

  it('sends expectedVersion without counterLabel on serve, complete, and no-show', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
        callingTickets: currentSnapshot.board.callingTickets.map((ticket) =>
          ticket.id === 't-call-1' ? { ...ticket, recallCount: 3 } : ticket
        ),
      },
    });
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-1', { expectedVersion: 4 });
    });

    await waitFor(() => {
      expect(screen.getByTestId('serving-card-t-serve-1')).toBeEnabled();
    });
    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );
    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledWith('t-serve-1', { expectedVersion: 7 });
    });

    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Vắng mặt',
        })
      ).toBeEnabled();
    });
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Vắng mặt',
      })
    );
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('B-001');
    expect(mockedNoShow).not.toHaveBeenCalled();
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xác nhận vắng mặt' }));
    await waitFor(() => {
      expect(mockedNoShow).toHaveBeenCalledWith('t-call-1', { expectedVersion: 4 });
    });
  });

  it('focuses the locally claimed CALLING card on COUNTER_007 when it is still present', async () => {
    const user = userEvent.setup();
    writeCounterLocalClaim('pk-alpha', 'user-1', {
      ticketId: 't-call-2',
      counterStaffId: 'cs-1',
    });
    mockedCallNext.mockRejectedValueOnce(
      makeApiError(
        409,
        'COUNTER_007',
        'Bạn đang có một lượt gọi chưa xử lý xong. Vui lòng xử lý xong lượt hiện tại trước khi gọi số tiếp theo.'
      )
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-2');

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');
    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    await waitFor(() => {
      expect(screen.getByTestId('calling-card-t-call-2')).toHaveFocus();
    });
    expect(screen.getByTestId('calling-card-t-call-2')).toHaveAttribute('data-highlighted', 'true');
    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent(
      'Bạn đang giữ phiếu B-002. Vui lòng xử lý phiếu này trước khi gọi số mới.'
    );
    expect(toast).not.toHaveTextContent('COUNTER_007');
    expect(screen.queryByTestId('action-error-banner')).not.toBeInTheDocument();
  });

  it('refreshes and explains COUNTER_007 when the locally claimed card is gone', async () => {
    const user = userEvent.setup();
    mockedCallNext.mockRejectedValueOnce(
      makeApiError(
        409,
        'COUNTER_007',
        'Bạn đang có một lượt gọi chưa xử lý xong. Vui lòng xử lý xong lượt hiện tại trước khi gọi số tiếp theo.'
      )
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');
    const callsBefore = mockedFetchSnapshot.mock.calls.length;

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');
    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    await waitFor(() => {
      expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
        'Bạn đang có một lượt gọi chưa xử lý xong.'
      );
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    expect(screen.getByTestId('action-error-banner')).not.toHaveTextContent('COUNTER_007');
  });

  it('handles 409 QUEUE_012 with a top banner naming the ticket, refetch, stale-card removal, and toast without retry', async () => {
    const user = userEvent.setup();
    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          servingTickets: [],
          completedTickets: [completedTicket],
        },
      });
      throw makeApiError(
        409,
        'QUEUE_012',
        'Phiếu thứ tự đã được thay đổi bởi thao tác khác. Vui lòng kiểm tra lại trạng thái mới nhất trước khi thực hiện.'
      );
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('conflict-banner')).toHaveTextContent('C-001');
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Phiếu C-001 đã được hoàn thành bởi thao tác khác.'
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('serving-card-t-serve-1')).not.toBeInTheDocument();
    });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it('handles 404 TICKET_001 with resolved recovery banner copy, refresh, stale-card removal, and removed-ticket toast without retry', async () => {
    const user = userEvent.setup();
    const ticketNotFoundMessage =
      'Không tìm thấy phiếu thứ tự trong hàng đợi hiện tại. Vui lòng làm mới bảng hàng đợi để cập nhật.';
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          servingTickets: [],
        },
        tickets: [],
      });
      throw makeApiError(404, 'TICKET_001', ticketNotFoundMessage);
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');
    const callsBefore = mockedFetchSnapshot.mock.calls.length;

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    await waitFor(() => {
      const banner = screen.getByTestId('conflict-banner');
      expect(banner).toHaveTextContent(`Phiếu C-001: ${ticketNotFoundMessage}`);
      expect(banner).not.toHaveTextContent('TICKET_001');
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Phiếu C-001 không còn trong hàng đợi hiện tại.'
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('serving-card-t-serve-1')).not.toBeInTheDocument();
    });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it('handles 400 TICKET_002 with resolved recovery banner copy, refresh, stale-card removal, and reconciliation toast without retry', async () => {
    const user = userEvent.setup();
    const invalidStateMessage =
      'Trạng thái phiếu thứ tự đã thay đổi và không còn phù hợp cho thao tác này. Vui lòng kiểm tra lại trạng thái mới nhất.';
    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          servingTickets: [],
          completedTickets: [completedTicket],
        },
      });
      throw makeApiError(400, 'TICKET_002', invalidStateMessage);
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');
    const callsBefore = mockedFetchSnapshot.mock.calls.length;

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    await waitFor(() => {
      const banner = screen.getByTestId('conflict-banner');
      expect(banner).toHaveTextContent(`Phiếu C-001: ${invalidStateMessage}`);
      expect(banner).not.toHaveTextContent('TICKET_002');
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Phiếu C-001 đã được hoàn thành bởi thao tác khác.'
      );
    });
    await waitFor(() => {
      expect(screen.queryByTestId('serving-card-t-serve-1')).not.toBeInTheDocument();
    });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it('keeps resolved TICKET_002 banner without a misleading stale-card toast when the refreshed ticket stays in the same status', async () => {
    const user = userEvent.setup();
    const invalidStateMessage =
      'Trạng thái phiếu thứ tự đã thay đổi và không còn phù hợp cho thao tác này. Vui lòng kiểm tra lại trạng thái mới nhất.';
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
        },
      });
      throw makeApiError(400, 'TICKET_002', invalidStateMessage);
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');
    const callsBefore = mockedFetchSnapshot.mock.calls.length;

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('conflict-banner')).toHaveTextContent(
        `Phiếu C-001: ${invalidStateMessage}`
      );
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    expect(screen.getByTestId('serving-card-t-serve-1')).toBeInTheDocument();
    expect(screen.queryByText(/không còn trong hàng đợi hiện tại/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/bởi thao tác khác/i)).not.toBeInTheDocument();
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it('shows an explanatory toast for stale cards and dismisses it manually', async () => {
    const user = userEvent.setup();
    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          servingTickets: [],
          completedTickets: [completedTicket],
        },
      });
      throw makeApiError(
        409,
        'QUEUE_012',
        'Phiếu thứ tự đã được thay đổi bởi thao tác khác. Vui lòng kiểm tra lại trạng thái mới nhất trước khi thực hiện.'
      );
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    const toast = await screen.findByRole('status');
    expect(toast).toHaveTextContent('Phiếu C-001 đã được hoàn thành bởi thao tác khác.');

    const toastStack = toast.parentElement;
    const stackClasses = toastStack?.className.split(/\s+/) ?? [];
    expect(stackClasses).toContain('inset-x-4');
    expect(stackClasses).toContain('ml-auto');
    expect(stackClasses).toContain('max-w-sm');
    expect(stackClasses).toContain('sm:left-auto');
    expect(stackClasses).toContain('sm:right-4');
    expect(stackClasses).toContain('sm:w-full');
    expect(stackClasses).not.toContain('right-4');
    expect(stackClasses).not.toContain('w-full');

    const toastMessage = toast.querySelector('span');
    const messageClasses = toastMessage?.className.split(/\s+/) ?? [];
    expect(messageClasses).toContain('min-w-0');
    expect(messageClasses).toContain('break-words');

    await user.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('maps SYS_002 counterLabel field errors from call-next onto the Call Label input', async () => {
    const user = userEvent.setup();
    mockedCallNext.mockRejectedValueOnce(
      Object.assign(makeApiError(400, 'SYS_002', 'Dữ liệu không hợp lệ.'), {
        fieldErrors: { counterLabel: 'Quầy phục vụ tối đa 50 ký tự.' },
      })
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    const input = screen.getByLabelText('Quầy phục vụ');
    await user.type(input, 'Quầy 02');
    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    await waitFor(() => {
      expect(input).toHaveAttribute('aria-invalid', 'true');
    });
    expect(screen.getByText('Quầy phục vụ tối đa 50 ký tự.')).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(screen.queryByTestId('action-error-banner')).not.toBeInTheDocument();
  });

  it('maps SYS_002 counterLabel field errors from recall onto the Call Label input', async () => {
    const user = userEvent.setup();
    mockedRecall.mockRejectedValueOnce(
      Object.assign(makeApiError(400, 'SYS_002', 'Dữ liệu không hợp lệ.'), {
        fieldErrors: { counterLabel: 'Quầy phục vụ không hợp lệ.' },
      })
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    const input = screen.getByLabelText('Quầy phục vụ');
    await user.type(input, 'Quầy 02');
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', { name: 'Gọi lại' })
    );

    await waitFor(() => {
      expect(input).toHaveAttribute('aria-invalid', 'true');
    });
    expect(screen.getByText('Quầy phục vụ không hợp lệ.')).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(screen.queryByTestId('action-error-banner')).not.toBeInTheDocument();
  });

  it('shows a plain Vietnamese error banner without retrying on call-next failure', async () => {
    const user = userEvent.setup();
    mockedCallNext.mockRejectedValueOnce(
      makeApiError(
        409,
        'QUEUE_009',
        'Các Điểm phục vụ của dịch vụ này đang bận. Vui lòng đợi một lượt phục vụ hoàn tất rồi gọi số tiếp theo.'
      )
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');
    await user.click(screen.getByRole('button', { name: 'Gọi số tiếp theo' }));

    await waitFor(() => {
      expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
        'Các Điểm phục vụ của dịch vụ này đang bận.'
      );
    });
    expect(screen.getByTestId('action-error-banner')).not.toHaveTextContent('QUEUE_009');
    expect(mockedCallNext).toHaveBeenCalledTimes(1);
  });

  it('shows a plain Vietnamese error banner without retrying on QUEUE_010', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    mockedServe.mockRejectedValueOnce(
      makeApiError(409, 'QUEUE_010', 'Chuyên viên được chọn hiện không khả dụng.')
    );
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
        'Điểm phục vụ được chọn hiện không khả dụng.'
      );
    });
    expect(screen.getByTestId('action-error-banner')).not.toHaveTextContent('QUEUE_010');
    expect(mockedServe).toHaveBeenCalledTimes(1);
  });

  it('blocks auto-balanced Walk-in serve without calling the API when no Service Point is effectively available', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint({ available: false })],
      },
    });
    renderConsole();

    const item = await screen.findByTestId('service-point-sp-lan');
    expect(item).toHaveAttribute('data-state', 'unavailable');

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );

    expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
      'Hiện không có Điểm phục vụ khả dụng để tiếp nhận khách. Vui lòng đợi một lượt phục vụ hoàn tất hoặc thử lại sau.'
    );
    expect(mockedServe).not.toHaveBeenCalled();
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a WAITING appointed ticket Service Point as committed and unselectable in the dock', async () => {
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
      tickets: [
        makeTicketResponse({
          id: 't-wait-appointed',
          ticketCode: 'D-001',
          status: 'WAITING',
          customerType: 'APPOINTMENT',
          providerId: 'sp-lan',
          providerName: 'Bác sĩ Lan',
          appointmentId: 'apt-1',
        }),
      ],
    });
    renderConsole();

    const item = await screen.findByTestId('service-point-sp-lan');
    expect(item).toHaveAttribute('data-state', 'committed');
    expect(item).toBeDisabled();
    expect(within(item).getByText('Đang giữ chỗ cho lịch hẹn')).toBeInTheDocument();
    expect(within(item).getByText('Không khả dụng')).toBeInTheDocument();
  });

  it('refreshes the snapshot on 409 QUEUE_010 without clearing the desk Service, Call Label, or selection', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    mockedServe.mockRejectedValueOnce(
      makeApiError(409, 'QUEUE_010', 'Chuyên viên được chọn hiện không khả dụng.')
    );
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Phòng 305');
    await user.click(screen.getByTestId('service-point-sp-lan'));
    const callsBefore = mockedFetchSnapshot.mock.calls.length;

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
        'Điểm phục vụ được chọn hiện không khả dụng.'
      );
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
    });
    expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Quầy phục vụ')).toHaveValue('Phòng 305');
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');
    expect(mockedServe).toHaveBeenCalledTimes(1);
  });

  it('shows snapshot and services error banners and recovers through manual refresh', async () => {
    const user = userEvent.setup();
    mockedFetchSnapshot.mockRejectedValueOnce(
      new Error('Không thể tải bảng điều phối. Vui lòng thử lại.')
    );
    mockedFetchServices.mockRejectedValueOnce(
      new Error('Không thể tải danh mục dịch vụ. Vui lòng thử lại.')
    );
    renderConsole();

    await waitFor(() => {
      expect(screen.getByTestId('snapshot-error-banner')).toHaveTextContent(
        'Không thể tải bảng điều phối. Vui lòng thử lại.'
      );
    });
    await waitFor(() => {
      expect(screen.getByTestId('services-error-banner')).toHaveTextContent(
        'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
      );
    });

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    await waitFor(() => {
      expect(screen.queryByTestId('snapshot-error-banner')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('services-error-banner')).not.toBeInTheDocument();
    });
    await screen.findByTestId('calling-card-t-call-1');
    expect(window.localStorage.getItem(COUNTER_SERVICE_STORAGE_KEY)).toBeDefined();
  });

  it('keeps the Service Point dock empty until a Service is selected, then lists service points', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole({ searchParams: '' });

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    });
    expect(screen.queryByTestId('service-point-dock')).not.toBeInTheDocument();
    expect(screen.queryByTestId('service-point-sp-lan')).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Dịch vụ đang phụ trách'), 'svc-1');

    const dock = await screen.findByTestId('service-point-dock');
    expect(within(dock).getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(within(dock).getByText('Khả dụng')).toBeInTheDocument();
    expect(within(dock).getByText('Đang phục vụ: 0')).toBeInTheDocument();
    expect(within(dock).getByText('Đã phục vụ hôm nay: 2')).toBeInTheDocument();
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'true');
  });

  it('sends an explicit providerId, resets to auto after a successful serve, and omits providerId thereafter', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    await user.click(screen.getByTestId('service-point-sp-lan'));
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');

    const card = screen.getByTestId('calling-card-t-call-1');
    await user.click(within(card).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-1', {
        expectedVersion: 4,
        providerId: 'sp-lan',
      });
    });
    await waitFor(() => {
      expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Tiếp nhận phục vụ',
        })
      ).toBeEnabled();
    });
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );
    await waitFor(() => {
      expect(mockedServe).toHaveBeenLastCalledWith('t-call-1', { expectedVersion: 4 });
    });
  });

  it('keeps the explicit selection and providerId after a QUEUE_010 error', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    mockedServe.mockRejectedValueOnce(
      makeApiError(409, 'QUEUE_010', 'Chuyên viên được chọn hiện không khả dụng.')
    );
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    await user.click(screen.getByTestId('service-point-sp-lan'));
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
        'Điểm phục vụ được chọn hiện không khả dụng.'
      );
    });
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');

    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Tiếp nhận phục vụ',
        })
      ).toBeEnabled();
    });
    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledTimes(2);
    });
    expect(mockedServe).toHaveBeenNthCalledWith(1, 't-call-1', {
      expectedVersion: 4,
      providerId: 'sp-lan',
    });
    expect(mockedServe).toHaveBeenNthCalledWith(2, 't-call-1', {
      expectedVersion: 4,
      providerId: 'sp-lan',
    });
  });

  it('marks the selected Service Point unavailable on board refresh and blocks serve with a helper', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    await user.click(screen.getByTestId('service-point-sp-lan'));
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint({ available: false })],
      },
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    await waitFor(() => {
      expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute(
        'data-state',
        'unavailable'
      );
    });
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-sp-lan')).toHaveTextContent('Không khả dụng');
    expect(screen.getByTestId('dock-selection-helper')).toHaveTextContent(
      'Điểm phục vụ đang chọn hiện không khả dụng - chọn Điểm phục vụ khác hoặc Tự động cân bằng.'
    );

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );
    expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
      'Điểm phục vụ đang chọn hiện không khả dụng - chọn Điểm phục vụ khác hoặc Tự động cân bằng.'
    );
    expect(mockedServe).not.toHaveBeenCalled();
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');
  });

  it('locks the dock for an appointed CALLING ticket, shows Đặt hẹn, commits its Service Point, and serves its appointed providerId', async () => {
    const user = userEvent.setup();
    const appointedCall = makeTicket({
      id: 't-call-app',
      ticketCode: 'B-003',
      status: 'CALLING',
      customerType: 'APPOINTMENT',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      counterLabel: 'Quầy 02',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      version: 4,
    });
    currentSnapshot = makeSnapshot({
      board: {
        workDate: '2026-12-20',
        serviceId: 'svc-1',
        waitingTickets: [],
        callingTickets: [appointedCall],
        servingTickets: [],
        completedTickets: [],
        servicePoints: [makeServicePoint()],
      },
      tickets: [
        makeTicketResponse({
          id: 't-call-app',
          ticketCode: 'B-003',
          status: 'CALLING',
          providerId: 'sp-lan',
          providerName: 'Bác sĩ Lan',
          appointmentId: 'apt-1',
        }),
      ],
    });
    renderConsole();

    const card = await screen.findByTestId('calling-card-t-call-app');
    expect(within(card).getByText('Đặt hẹn: Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByTestId('dock-override-lock-message')).toHaveTextContent(
      'Phiếu đặt hẹn khóa chọn Điểm phục vụ.'
    );
    expect(screen.getByTestId('service-point-auto')).toBeDisabled();
    expect(screen.getByTestId('service-point-sp-lan')).toBeDisabled();
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('data-state', 'committed');
    expect(screen.getByTestId('service-point-sp-lan')).toHaveTextContent('Không khả dụng');

    await user.click(within(card).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-app', {
        expectedVersion: 4,
        providerId: 'sp-lan',
      });
    });

    currentSnapshot = makeSnapshot({
      board: {
        workDate: '2026-12-20',
        serviceId: 'svc-1',
        waitingTickets: [],
        callingTickets: [],
        servingTickets: [],
        completedTickets: [{ ...appointedCall, status: 'COMPLETED' }],
        servicePoints: [makeServicePoint()],
      },
      tickets: [
        makeTicketResponse({
          id: 't-call-app',
          ticketCode: 'B-003',
          status: 'COMPLETED',
          providerId: 'sp-lan',
          providerName: 'Bác sĩ Lan',
          appointmentId: 'apt-1',
        }),
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => {
      expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('data-state', 'available');
    });
    expect(screen.queryByTestId('dock-override-lock-message')).not.toBeInTheDocument();
  });

  it('never lets an explicit dock selection override an appointed ticket', async () => {
    const user = userEvent.setup();
    const walkInCall = makeTicket({
      id: 't-call-1',
      ticketCode: 'B-001',
      status: 'CALLING',
      counterStaffId: 'cs-2',
      counterStaffName: 'Trần Văn B',
      counterLabel: 'Phòng 201',
      version: 4,
    });
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [walkInCall],
        servicePoints: [
          makeServicePoint(),
          makeServicePoint({ staffId: 'sp-minh', staffCode: 'SP-02', fullName: 'Bác sĩ Minh' }),
        ],
      },
    });
    renderConsole();
    await screen.findByTestId('service-point-sp-minh');

    await user.click(screen.getByTestId('service-point-sp-minh'));
    expect(screen.getByTestId('service-point-sp-minh')).toHaveAttribute('aria-pressed', 'true');

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [
          {
            ...walkInCall,
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
          },
        ],
        servicePoints: [
          makeServicePoint(),
          makeServicePoint({ staffId: 'sp-minh', staffCode: 'SP-02', fullName: 'Bác sĩ Minh' }),
        ],
      },
      tickets: [
        makeTicketResponse({
          id: 't-call-1',
          ticketCode: 'B-001',
          status: 'CALLING',
          providerId: 'sp-lan',
          providerName: 'Bác sĩ Lan',
        }),
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    const card = screen.getByTestId('calling-card-t-call-1');
    await waitFor(() => {
      expect(within(card).getByText('Đặt hẹn: Bác sĩ Lan')).toBeInTheDocument();
    });
    expect(screen.getByTestId('dock-override-lock-message')).toBeInTheDocument();
    expect(screen.getByTestId('service-point-sp-minh')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-sp-minh')).toBeDisabled();

    await user.click(within(card).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-1', {
        expectedVersion: 4,
        providerId: 'sp-lan',
      });
    });
  });

  it('labels reserved Service Points across all Services and disables explicit selection', async () => {
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
      appointments: [
        makeAppointment({
          serviceId: 'svc-2',
          serviceCode: 'SVC-0002',
          serviceName: 'Tư vấn',
          requestedProviderId: 'sp-lan',
          workDate: '2026-12-20',
          slotStart: '10:00:00',
        }),
      ],
      serverTimeUtc: '2026-12-20T10:00:00.000Z',
    });
    renderConsole();

    const item = await screen.findByTestId('service-point-sp-lan');
    expect(item).toHaveAttribute('data-state', 'reserved');
    expect(item).toBeDisabled();
    expect(within(item).getByText('Sắp có lịch hẹn 10:00')).toBeInTheDocument();
    expect(within(item).getByText('Không khả dụng')).toBeInTheDocument();
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'true');
  });

  it('revalidates the reservation window at serve action time and blocks without auto-switching', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
      appointments: [
        makeAppointment({
          serviceId: 'svc-1',
          requestedProviderId: 'sp-lan',
          workDate: '2026-12-20',
          slotStart: '10:00:00',
        }),
      ],
      serverTimeUtc: '2026-12-20T09:43:00.000Z',
    });
    renderConsole();

    const item = await screen.findByTestId('service-point-sp-lan');
    expect(item).toHaveAttribute('data-state', 'available');
    await user.click(item);
    expect(item).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');

    const afterLoad = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(afterLoad + 60_000);

    await user.click(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
        name: 'Tiếp nhận phục vụ',
      })
    );

    expect(screen.getByTestId('action-error-banner')).toHaveTextContent(
      'Điểm phục vụ sắp có lịch hẹn 10:00 - chọn người khác hoặc Tự động cân bằng'
    );
    expect(mockedServe).not.toHaveBeenCalled();
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'false');
  });

  it('keeps Vắng mặt locked and focusable with an accessible description and toasts when activated while locked', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 0,
            calledAt: null,
          }),
        ],
        servingTickets: [],
        completedTickets: [],
      },
    });
    renderConsole();

    const card = await screen.findByTestId('calling-card-t-call-1');
    const noShowButton = within(card).getByRole('button', { name: 'Vắng mặt' });
    expect(noShowButton).toHaveAttribute('aria-disabled', 'true');
    expect(noShowButton).not.toBeDisabled();
    expect(noShowButton).not.toHaveAttribute('aria-describedby');

    act(() => {
      noShowButton.focus();
    });
    expect(noShowButton).toHaveFocus();
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
    expect(noShowButton).toHaveAttribute('aria-describedby', tooltip.id);

    await user.click(noShowButton);

    expect(await screen.findByRole('status')).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
    expect(mockedNoShow).not.toHaveBeenCalled();
  });

  it('unlocks Vắng mặt after three recalls and routes N to the sole CALLING card', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 3,
            calledAt: null,
          }),
        ],
        servingTickets: [],
        completedTickets: [],
      },
    });
    renderConsole();

    const card = await screen.findByTestId('calling-card-t-call-1');
    const noShowButton = within(card).getByRole('button', { name: 'Vắng mặt' });
    expect(noShowButton).toBeEnabled();
    expect(noShowButton).not.toHaveAttribute('aria-disabled');
    expect(noShowButton).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'n', altKey: true });
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('B-001');
    expect(mockedNoShow).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(mockedNoShow).toHaveBeenCalledWith('t-call-1', { expectedVersion: 4 });
    });
  });

  it('uses the server Date offset rather than the skewed client clock for the no-show gate', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T09:55:00.000Z'));
    currentSnapshot = makeSnapshot({
      serverTimeUtc: '2026-12-20T10:00:00.000Z',
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            version: 4,
            recallCount: 0,
            calledAt: '2026-12-20 09:56:00',
          }),
        ],
        servingTickets: [],
        completedTickets: [],
      },
    });
    renderConsole();

    const slowCard = await screen.findByTestId('calling-card-t-call-1');
    expect(within(slowCard).getByRole('button', { name: 'Vắng mặt' })).toBeEnabled();
  });

  it('keeps Vắng mặt locked when a fast client clock disagrees with the server clock', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:05:00.000Z'));
    currentSnapshot = makeSnapshot({
      serverTimeUtc: '2026-12-20T10:00:00.000Z',
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            version: 4,
            recallCount: 0,
            calledAt: '2026-12-20 09:58:00',
          }),
        ],
        servingTickets: [],
        completedTickets: [],
      },
    });
    renderConsole();

    const fastCard = await screen.findByTestId('calling-card-t-call-1');
    const fastButton = within(fastCard).getByRole('button', { name: 'Vắng mặt' });
    expect(fastButton).toHaveAttribute('aria-disabled', 'true');
    expect(fastButton).not.toBeDisabled();
    act(() => {
      fastButton.focus();
    });
    const fastTooltip = await screen.findByRole('tooltip');
    expect(fastButton).toHaveAttribute('aria-describedby', fastTooltip.id);
  });

  it('renders a live serving timer that turns amber at 100% and crimson at 150%', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T09:59:59.000Z'));
    mockedFetchServices.mockResolvedValue([
      { ...services[0]!, standardDuration: 1 },
      ...services.slice(1),
    ]);
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [],
        servingTickets: [
          makeTicket({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Bác sĩ Lan',
            version: 7,
            servedAt: '2026-12-20 09:59:00',
          }),
        ],
        completedTickets: [],
      },
    });
    mockedFetchSnapshot.mockImplementation(async (serviceId) => {
      const snapshot = currentSnapshot;
      return {
        ...snapshot,
        serverTimeUtc: new Date(Date.now()).toISOString(),
        board: {
          ...snapshot.board,
          serviceId: serviceId ?? snapshot.board.serviceId,
          waitingTickets: [...snapshot.board.waitingTickets],
          callingTickets: [...snapshot.board.callingTickets],
          servingTickets: [...snapshot.board.servingTickets],
          completedTickets: [...snapshot.board.completedTickets],
        },
        appointments: [...snapshot.appointments],
        tickets: [...snapshot.tickets],
      };
    });
    renderConsole();

    await screen.findByTestId('serving-card-t-serve-1');
    expect(screen.getByTestId('serving-timer-t-serve-1')).toHaveTextContent('00:59');
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'normal'
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent(/^01:0[01]$/);
    expect(screen.getByText('Quá thời lượng chuẩn')).toBeInTheDocument();
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'overtime'
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent(/^01:3[01]$/);
    expect(screen.getByText('Sắp tự động hoàn thành')).toBeInTheDocument();
    expect(screen.getByText('tối đa 60 giây')).toBeInTheDocument();
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'auto_complete_imminent'
    );
  });

  it('retains amber overtime without auto-completion warning when the Tenant flag is disabled', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    mockedFetchServices.mockResolvedValue([
      { ...services[0]!, standardDuration: 1 },
      ...services.slice(1),
    ]);
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [],
        servingTickets: [
          makeTicket({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Bác sĩ Lan',
            version: 7,
            servedAt: '2026-12-20 09:59:00',
          }),
        ],
        completedTickets: [],
        autoCompleteEnabled: false,
      },
    });
    mockedFetchSnapshot.mockImplementation(async (serviceId) => {
      const snapshot = currentSnapshot;
      return {
        ...snapshot,
        serverTimeUtc: new Date(Date.now()).toISOString(),
        board: {
          ...snapshot.board,
          serviceId: serviceId ?? snapshot.board.serviceId,
          waitingTickets: [...snapshot.board.waitingTickets],
          callingTickets: [...snapshot.board.callingTickets],
          servingTickets: [...snapshot.board.servingTickets],
          completedTickets: [...snapshot.board.completedTickets],
        },
        appointments: [...snapshot.appointments],
        tickets: [...snapshot.tickets],
      };
    });
    renderConsole();

    await screen.findByTestId('serving-card-t-serve-1');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(31_000);
    });

    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent(/^01:3[01]$/);
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'overtime'
    );
    expect(screen.getByText('Quá thời lượng chuẩn')).toBeInTheDocument();
    expect(screen.queryByText('Sắp tự động hoàn thành')).not.toBeInTheDocument();
    expect(screen.queryByText('tối đa 60 giây')).not.toBeInTheDocument();
  });

  it('shows the auto-complete toast when a SERVING card leaves on snapshot refresh with autoCompleted=true', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      autoCompleted: true,
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [],
        completedTickets: [completedTicket],
      },
      tickets: [
        makeTicketResponse({
          id: 't-serve-1',
          ticketCode: 'C-001',
          status: 'COMPLETED',
          autoCompleted: true,
        }),
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Nền tảng đã tự động hoàn thành phiếu thứ tự C-001 (vượt 150% định mức).'
    );
  });

  it('does not show an auto-complete toast for ordinary manual completion', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      autoCompleted: false,
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [],
        completedTickets: [completedTicket],
      },
      tickets: [
        makeTicketResponse({
          id: 't-serve-1',
          ticketCode: 'C-001',
          status: 'COMPLETED',
          autoCompleted: false,
        }),
      ],
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));

    await waitFor(() => {
      expect(screen.queryByTestId('serving-card-t-serve-1')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('emits a single auto-complete toast when conflict recovery and the watcher observe the same disappearance', async () => {
    const user = userEvent.setup();
    const completedTicket = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'COMPLETED',
      autoCompleted: true,
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      version: 8,
    });
    mockedComplete.mockImplementationOnce(async () => {
      currentSnapshot = makeSnapshot({
        board: {
          ...currentSnapshot.board,
          servingTickets: [],
          completedTickets: [completedTicket],
        },
        tickets: [
          makeTicketResponse({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'COMPLETED',
            autoCompleted: true,
          }),
        ],
      });
      throw makeApiError(
        409,
        'QUEUE_012',
        'Phiếu thứ tự đã được thay đổi bởi thao tác khác. Vui lòng kiểm tra lại trạng thái mới nhất trước khi thực hiện.'
      );
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    await user.click(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    );

    await waitFor(() => {
      expect(screen.getByTestId('conflict-banner')).toHaveTextContent('C-001');
    });
    const toasts = await screen.findAllByText(
      'Nền tảng đã tự động hoàn thành phiếu thứ tự C-001 (vượt 150% định mức).'
    );
    expect(toasts).toHaveLength(1);
  });

  it('routes Alt+Enter, Alt+R, Alt+S, and Alt+N shortcuts to the sole CALLING card and call-next, and ignores bare keys and Alt+Space', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 3,
          }),
        ],
        servingTickets: [],
        completedTickets: [],
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    const input = screen.getByLabelText('Quầy phục vụ');
    await user.type(input, 'Quầy 02');
    act(() => {
      input.blur();
    });

    // Bare keys without Alt and OS-reserved Alt+Space must not fire transitions.
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(window, { key: 'Enter', code: 'NumpadEnter' });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    fireEvent.keyDown(window, { key: ' ', code: 'Space', altKey: true });
    fireEvent.keyDown(window, { key: 'r', code: 'KeyR' });
    fireEvent.keyDown(window, { key: 's', code: 'KeyS' });
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedCallNext).not.toHaveBeenCalled();
    expect(mockedRecall).not.toHaveBeenCalled();
    expect(mockedServe).not.toHaveBeenCalled();
    expect(mockedNoShow).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', altKey: true });
    await waitFor(() => {
      expect(mockedCallNext).toHaveBeenCalledWith({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      });
    });
    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Gọi lại',
        })
      ).toBeEnabled();
    });

    fireEvent.keyDown(window, { key: 'r', altKey: true });
    await waitFor(() => {
      expect(mockedRecall).toHaveBeenCalledWith('t-call-1', {
        expectedVersion: 4,
        counterLabel: 'Quầy 02',
      });
    });
    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Tiếp nhận phục vụ',
        })
      ).toBeEnabled();
    });

    fireEvent.keyDown(window, { key: 's', altKey: true });
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-1', { expectedVersion: 4 });
    });
    await waitFor(() => {
      expect(
        within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
          name: 'Vắng mặt',
        })
      ).toBeEnabled();
    });

    fireEvent.keyDown(window, { key: 'n', altKey: true });
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('B-001');
    expect(mockedNoShow).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(mockedNoShow).toHaveBeenCalledWith('t-call-1', { expectedVersion: 4 });
    });
  });

  it('targets the locally claimed CALLING card when multiple CALLING cards exist', async () => {
    writeCounterLocalClaim('pk-alpha', 'user-1', {
      ticketId: 't-call-2',
      counterStaffId: 'cs-1',
    });
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('calling-card-t-call-2');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });
    const spotlight = screen.getByTestId('active-ticket-spotlight');
    expect(spotlight).toHaveAttribute('data-spotlight-status', 'CALLING');
    expect(within(spotlight).getByText('B-002')).toBeInTheDocument();
    expect(within(spotlight).getByText('Quầy phục vụ: Quầy 02')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 's', altKey: true });

    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-2', { expectedVersion: 5 });
    });
  });

  it('ignores Alt+R/S/N when multiple CALLING cards exist without a local claim', async () => {
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    fireEvent.keyDown(window, { key: 's', altKey: true });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockedServe).not.toHaveBeenCalled();
  });

  it('auto-targets Alt+C only when exactly one SERVING card exists', async () => {
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    fireEvent.keyDown(window, { key: 'c', altKey: true });

    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledWith('t-serve-1', { expectedVersion: 7 });
    });
  });

  it('shows a guard toast for Alt+C with multiple SERVING cards and completes a selected card once focus leaves interactive controls', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [
          makeTicket({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Bác sĩ Lan',
            version: 7,
          }),
          makeTicket({
            id: 't-serve-2',
            ticketCode: 'C-002',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Phòng 201',
            version: 3,
          }),
        ],
      },
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-2');

    fireEvent.keyDown(window, { key: 'c', altKey: true });

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Chọn một thẻ đang phục vụ để hoàn thành'
    );
    expect(mockedComplete).not.toHaveBeenCalled();

    const servingCard = screen.getByTestId('serving-card-t-serve-2');
    const selectButton = within(servingCard).getByRole('button', { name: 'Chọn phiếu C-002' });
    await user.click(selectButton);
    expect(selectButton).toHaveAttribute('aria-pressed', 'true');

    // Global Alt+C is suppressed while focus sits on a native <button>
    fireEvent.keyDown(selectButton, { key: 'c', altKey: true });
    expect(mockedComplete).not.toHaveBeenCalled();

    act(() => {
      selectButton.blur();
    });
    fireEvent.keyDown(window, { key: 'c', altKey: true });

    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledWith('t-serve-2', { expectedVersion: 3 });
    });
  });

  it('completes an explicitly selected SERVING card with Alt+C even after focus moves away and clears selection when the ticket leaves SERVING', async () => {
    const user = userEvent.setup();
    const servingOne = makeTicket({
      id: 't-serve-1',
      ticketCode: 'C-001',
      status: 'SERVING',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      providerName: 'Bác sĩ Lan',
      version: 7,
    });
    const servingTwo = makeTicket({
      id: 't-serve-2',
      ticketCode: 'C-002',
      status: 'SERVING',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      providerName: 'Phòng 201',
      version: 3,
    });
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [servingOne, servingTwo],
      },
    });
    renderConsole();
    const firstCard = await screen.findByTestId('serving-card-t-serve-1');
    const secondCard = await screen.findByTestId('serving-card-t-serve-2');
    const firstSelectBtn = within(firstCard).getByRole('button', { name: 'Chọn phiếu C-001' });
    const secondSelectBtn = within(secondCard).getByRole('button', { name: 'Chọn phiếu C-002' });

    // Select second card by keyboard (focus selection button + Enter)
    act(() => {
      secondSelectBtn.focus();
    });
    await user.keyboard('{Enter}');
    expect(secondCard).toHaveAttribute('data-selected', 'true');
    expect(secondSelectBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(secondCard).getByTestId('serving-selected-badge-t-serve-2')).toHaveTextContent(
      'Đang chọn · Alt+C'
    );

    // Move focus away from the button onto document body; Alt+C still completes the selected card
    act(() => {
      secondSelectBtn.blur();
    });
    fireEvent.keyDown(window, { key: 'c', altKey: true });

    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledWith('t-serve-2', { expectedVersion: 3 });
    });

    // Click first card's selection button to select it, then remove it on snapshot refresh
    const servingThree = makeTicket({
      id: 't-serve-3',
      ticketCode: 'C-003',
      status: 'SERVING',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      providerName: 'Phòng 202',
      version: 2,
    });
    await user.click(firstSelectBtn);
    expect(firstCard).toHaveAttribute('data-selected', 'true');
    expect(firstSelectBtn).toHaveAttribute('aria-pressed', 'true');

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [servingTwo, servingThree],
      },
    });
    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    await screen.findByTestId('serving-card-t-serve-3');
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });

    // Stale selection cleared cleanly -> Alt+C prompts to select a card rather than targeting stale ID
    mockedComplete.mockClear();
    fireEvent.keyDown(window, { key: 'c', altKey: true });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Chọn một thẻ đang phục vụ để hoàn thành'
    );
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it('shows the dynamic no-show lock requirement when Alt+N is pressed while locked', async () => {
    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
      currentSnapshot = makeSnapshot({
        serverTimeUtc: '2026-12-20T10:00:00.000Z',
        board: {
          ...makeSnapshot().board,
          waitingTickets: [],
          callingTickets: [
            makeTicket({
              id: 't-call-1',
              ticketCode: 'A014',
              status: 'CALLING',
              counterStaffId: 'cs-1',
              counterLabel: 'Quầy 02',
              recallCount: 1,
              calledAt: '2026-12-20T09:58:45.000Z',
            }),
          ],
          servingTickets: [],
        },
      });
      renderConsole();
      await screen.findByTestId('calling-card-t-call-1');

      fireEvent.keyDown(window, { key: 'n', altKey: true });
      const toast = await screen.findByRole('status');
      expect(toast).toHaveTextContent(
        'Chưa đủ điều kiện vắng mặt. Gọi lại thêm 2 lần hoặc chờ 01:45 để mở khóa.'
      );
      expect(mockedNoShow).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does nothing for Alt+C when no SERVING cards exist', async () => {
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [],
      },
    });
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');

    fireEvent.keyDown(window, { key: 'c', altKey: true });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockedComplete).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('ignores shortcuts inside editable elements, during IME composition, and with extra modifiers held', async () => {
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    const input = screen.getByLabelText('Quầy phục vụ');
    act(() => {
      input.focus();
    });
    fireEvent.keyDown(input, { key: 's', altKey: true });

    const select = screen.getByLabelText('Dịch vụ đang phụ trách');
    act(() => {
      select.focus();
    });
    fireEvent.keyDown(select, { key: 's', altKey: true });

    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const editorChild = document.createElement('span');
    editor.appendChild(editorChild);
    document.body.appendChild(editor);
    editorChild.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', altKey: true, bubbles: true, cancelable: true })
    );
    editor.remove();

    const imeEvent = new KeyboardEvent('keydown', {
      key: 's',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(imeEvent, 'isComposing', { value: true });
    window.dispatchEvent(imeEvent);

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey'] as const) {
      const modifierEvent = new KeyboardEvent('keydown', {
        key: 's',
        altKey: true,
        bubbles: true,
        cancelable: true,
        [modifier]: true,
      });
      window.dispatchEvent(modifierEvent);
    }

    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedServe).not.toHaveBeenCalled();
  });

  it('suppresses all shortcuts on focused interactive controls', async () => {
    renderConsole();
    await screen.findByTestId('calling-card-t-call-1');
    await screen.findByTestId('serving-card-t-serve-1');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    const completeButton = within(screen.getByTestId('serving-card-t-serve-1')).getByRole(
      'button',
      { name: 'Hoàn thành' }
    );
    completeButton.focus();

    for (const [key, code] of [
      ['Enter', 'Enter'],
      ['Enter', 'NumpadEnter'],
      ['r', 'KeyR'],
      ['s', 'KeyS'],
      ['c', 'KeyC'],
      ['n', 'KeyN'],
    ] as const) {
      const event = new KeyboardEvent('keydown', {
        key,
        code,
        altKey: true,
        bubbles: true,
        cancelable: true,
      });
      completeButton.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedCallNext).not.toHaveBeenCalled();
    expect(mockedRecall).not.toHaveBeenCalled();
    expect(mockedServe).not.toHaveBeenCalled();
    expect(mockedComplete).not.toHaveBeenCalled();
    expect(mockedNoShow).not.toHaveBeenCalled();
  });

  it('suppresses shortcuts while a Service Point dock button has focus and dispatches Alt+S after focus leaves it', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
          }),
        ],
        servingTickets: [],
        completedTickets: [],
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    const pointButton = screen.getByTestId('service-point-sp-lan');
    await user.click(pointButton);
    expect(pointButton).toHaveFocus();

    const focusedServeEvent = new KeyboardEvent('keydown', {
      key: 's',
      code: 'KeyS',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    pointButton.dispatchEvent(focusedServeEvent);
    expect(focusedServeEvent.defaultPrevented).toBe(false);
    expect(mockedServe).not.toHaveBeenCalled();

    act(() => {
      pointButton.blur();
    });
    fireEvent.keyDown(window, { key: 's', altKey: true });
    await waitFor(() => {
      expect(mockedServe).toHaveBeenCalledWith('t-call-1', {
        expectedVersion: 4,
        providerId: 'sp-lan',
      });
    });
  });

  it('toggles workstation shortcuts off and on, persists per tenant:user, gates transitions, and toggles aria-keyshortcuts', async () => {
    const user = userEvent.setup();
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    const toggle = screen.getByTestId('toggle-shortcuts-button');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Alt+Enter'
    );

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(false);
    expect(readCounterShortcutsEnabled('pk-beta', 'user-1')).toBe(true);
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).not.toHaveAttribute(
      'aria-keyshortcuts'
    );
    expect(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    ).not.toHaveAttribute('aria-keyshortcuts');

    act(() => {
      toggle.blur();
    });
    fireEvent.keyDown(window, { key: 'c', altKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();

    // Re-enabling restores aria-keyshortcuts and allows Alt+C again.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Alt+Enter'
    );

    act(() => {
      toggle.blur();
    });
    fireEvent.keyDown(window, { key: 'c', altKey: true });
    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledWith('t-serve-1', { expectedVersion: 7 });
    });
  });

  it('restores a persisted disabled shortcuts preference on mount', async () => {
    writeCounterShortcutsEnabled('pk-alpha', 'user-1', false);
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    expect(screen.getByTestId('toggle-shortcuts-button')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Gọi số tiếp theo' })).not.toHaveAttribute(
      'aria-keyshortcuts'
    );

    fireEvent.keyDown(window, { key: 'c', altKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it('resets the explicit Service Point selection when switching Services', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
      },
    });
    renderConsole();
    await screen.findByTestId('service-point-sp-lan');

    await user.click(screen.getByTestId('service-point-sp-lan'));
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'true');

    await user.selectOptions(screen.getByLabelText('Dịch vụ đang phụ trách'), 'svc-2');
    await waitFor(() => {
      expect(screen.getByTestId('service-point-auto')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByTestId('service-point-sp-lan')).toHaveAttribute('aria-pressed', 'false');
  });

  it('ignores key auto-repeat and only prevents default when a shortcut applies', async () => {
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [],
      },
    });
    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    const repeatEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      altKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(repeatEvent);
    expect(repeatEvent.defaultPrevented).toBe(false);
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedCallNext).not.toHaveBeenCalled();

    const inapplicableEvent = new KeyboardEvent('keydown', {
      key: 'r',
      code: 'KeyR',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(inapplicableEvent);
    expect(inapplicableEvent.defaultPrevented).toBe(false);

    const callLabelInput = screen.getByLabelText('Quầy phục vụ');
    await userEvent.setup().type(callLabelInput, 'Quầy 02');
    act(() => {
      callLabelInput.blur();
    });
    const applicableEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'NumpadEnter',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(applicableEvent);
    expect(applicableEvent.defaultPrevented).toBe(true);
    await waitFor(() => {
      expect(mockedCallNext).toHaveBeenCalledWith({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      });
    });
  });

  it('shows per-action pending spinner and aria-busy only on the active button while a mutation is in flight', async () => {
    const user = userEvent.setup();
    let resolveRecall: ((ticket: CounterTicket) => void) | null = null;
    mockedRecall.mockImplementationOnce(
      () =>
        new Promise<CounterTicket>((resolve) => {
          resolveRecall = resolve;
        })
    );
    renderConsole();
    const card1 = await screen.findByTestId('calling-card-t-call-1');
    const card2 = await screen.findByTestId('calling-card-t-call-2');

    await user.click(within(card1).getByRole('button', { name: 'Gọi lại' }));

    const activeRecall = await within(card1).findByRole('button', { name: 'Đang gọi lại…' });
    expect(activeRecall).toBeDisabled();
    expect(activeRecall).toHaveAttribute('aria-busy', 'true');
    expect(activeRecall.querySelector('svg.animate-spin')).not.toBeNull();

    const siblingServe = within(card1).getByRole('button', { name: 'Tiếp nhận phục vụ' });
    expect(siblingServe).toBeDisabled();
    expect(siblingServe).not.toHaveAttribute('aria-busy');
    expect(siblingServe.querySelector('svg.animate-spin')).toBeNull();

    const otherCardRecall = within(card2).getByRole('button', { name: 'Gọi lại' });
    expect(otherCardRecall).toBeDisabled();
    expect(otherCardRecall).not.toHaveAttribute('aria-busy');

    await act(async () => {
      resolveRecall?.(makeTicketResponse());
    });

    await waitFor(() => {
      expect(within(card1).getByRole('button', { name: 'Gọi lại' })).toBeEnabled();
    });
    expect(within(card1).getByRole('button', { name: 'Gọi lại' })).not.toHaveAttribute('aria-busy');
  });

  it('focuses confirm button on no-show dialog open, cancels with Escape restoring calling card focus, and suppresses global shortcuts while open', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 3,
          }),
        ],
      },
    });
    renderConsole();
    const card = await screen.findByTestId('calling-card-t-call-1');
    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');

    await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('B-001');
    const confirmButton = within(dialog).getByRole('button', { name: 'Xác nhận vắng mặt' });
    expect(confirmButton).toHaveFocus();
    expect(confirmButton.className).toContain('bg-nt-crimson-ink');

    // Global shortcuts must be ignored while dialog is open.
    fireEvent.keyDown(window, { key: 'Enter', code: 'Enter', altKey: true });
    fireEvent.keyDown(window, { key: 'r', altKey: true });
    fireEvent.keyDown(window, { key: 's', altKey: true });
    fireEvent.keyDown(window, { key: 'c', altKey: true });
    fireEvent.keyDown(window, { key: 'n', altKey: true });
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockedCallNext).not.toHaveBeenCalled();
    expect(mockedRecall).not.toHaveBeenCalled();
    expect(mockedServe).not.toHaveBeenCalled();
    expect(mockedComplete).not.toHaveBeenCalled();
    expect(mockedNoShow).not.toHaveBeenCalled();

    // Pressing Escape cancels and restores focus to the calling card.
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(card).toHaveFocus();
    expect(mockedNoShow).not.toHaveBeenCalled();
  });

  it('blocks Escape and backdrop clicks while the no-show mutation is in flight', async () => {
    const user = userEvent.setup();
    let resolveNoShow: ((ticket: CounterTicket) => void) | null = null;
    mockedNoShow.mockImplementationOnce(
      () =>
        new Promise<CounterTicket>((resolve) => {
          resolveNoShow = resolve;
        })
    );
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 3,
          }),
        ],
      },
    });
    renderConsole();
    const card = await screen.findByTestId('calling-card-t-call-1');

    await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận vắng mặt' }));

    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: 'Đang xử lý…' })).toBeDisabled();
    });
    expect(within(dialog).getByRole('button', { name: 'Đang xử lý…' })).toHaveAttribute(
      'aria-busy',
      'true'
    );
    expect(within(dialog).getByRole('button', { name: 'Hủy' })).toBeDisabled();

    // Escape and backdrop clicks must not close the dialog while in flight.
    await user.keyboard('{Escape}');
    fireEvent.click(dialog.parentElement!);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    await act(async () => {
      resolveNoShow?.(makeTicketResponse({ status: 'NO_SHOW' }));
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('auto-closes the no-show confirmation dialog if a background refresh removes the ticket from callingTickets', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            counterLabel: 'Quầy 02',
            version: 4,
            recallCount: 3,
          }),
        ],
      },
    });
    renderConsole();
    const card = await screen.findByTestId('calling-card-t-call-1');

    await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        callingTickets: [],
      },
    });
    // Radix Dialog marks background content aria-hidden and pointer-events: none while open.
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới', hidden: true }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(mockedNoShow).not.toHaveBeenCalled();
  });

  it('replaces the empty Kanban board with a Vietnamese session-expired recovery card on HTTP 401 and allows manual retry', async () => {
    const user = userEvent.setup();
    const unauthorizedError = Object.assign(
      new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'),
      { name: 'CounterApiError', status: 401, errorCode: 'SYS_008' }
    );
    mockedFetchSnapshot.mockRejectedValueOnce(unauthorizedError);

    renderConsole();

    const expiredCard = await screen.findByTestId('counter-session-expired-card');
    expect(expiredCard).toBeInTheDocument();
    expect(screen.queryByTestId('calling-column')).not.toBeInTheDocument();
    expect(screen.queryByTestId('waiting-column')).not.toBeInTheDocument();
    expect(screen.queryByTestId('snapshot-error-banner')).not.toBeInTheDocument();
    expect(expiredCard.textContent).not.toContain('SYS_008');
    expect(expiredCard.textContent).not.toContain('AUTH_005');

    const loginLink = within(expiredCard).getByRole('link', { name: /Đăng nhập lại/i });
    expect(loginLink).toHaveAttribute('href', '/login?reason=expired&tenantCode=pk-alpha');

    mockedFetchSnapshot.mockResolvedValue(makeSnapshot());
    await user.click(within(expiredCard).getByRole('button', { name: /Thử lại/i }));

    await screen.findByTestId('calling-column');
    expect(screen.queryByTestId('counter-session-expired-card')).not.toBeInTheDocument();
  });

  it('switches to the session-expired recovery card when a queue mutation returns HTTP 401', async () => {
    const user = userEvent.setup();
    const unauthorizedError = Object.assign(
      new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'),
      { name: 'CounterApiError', status: 401, errorCode: 'SYS_008' }
    );
    mockedCallNext.mockRejectedValueOnce(unauthorizedError);

    renderConsole();
    await screen.findByTestId('calling-column');
    await waitFor(() => {
      expect(screen.getByLabelText('Dịch vụ đang phụ trách')).toHaveValue('svc-1');
    });

    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');
    await user.click(screen.getByRole('button', { name: /Gọi số tiếp theo/i }));

    const expiredCard = await screen.findByTestId('counter-session-expired-card');
    expect(expiredCard).toBeInTheDocument();
    expect(screen.queryByTestId('calling-column')).not.toBeInTheDocument();
    expect(within(expiredCard).getByRole('link', { name: /Đăng nhập lại/i })).toHaveAttribute(
      'href',
      '/login?reason=expired&tenantCode=pk-alpha'
    );
  });

  it('pauses toast expiry on hover and keyboard focus until both leave, and dismisses immediately on close', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    try {
      // Locked no-show ticket triggers a toast when clicking Vắng mặt
      currentSnapshot = makeSnapshot({
        board: {
          ...makeSnapshot().board,
          callingTickets: [
            makeTicket({
              id: 't-call-locked',
              ticketCode: 'B-099',
              status: 'CALLING',
              counterStaffId: 'cs-1',
              counterLabel: 'Quầy 02',
              calledAt: '2026-12-20T09:59:50.000Z',
              recallCount: 0,
            }),
          ],
        },
        serverTimeUtc: '2026-12-20T10:00:00.000Z',
      });

      render(
        <QueryClientProvider client={createTestQueryClient()}>
          <TooltipProvider delayDuration={0} disableHoverableContent={false}>
            <LiveAnnouncerProvider politeQueueDelayMs={0}>
              <NuqsTestingAdapter searchParams="?serviceId=svc-1" hasMemory>
                <CounterConsole tenantCode="pk-alpha" userId="user-1" />
              </NuqsTestingAdapter>
            </LiveAnnouncerProvider>
          </TooltipProvider>
        </QueryClientProvider>
      );

      const card = await screen.findByTestId('calling-card-t-call-locked');
      await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));

      const toastContainer = await waitFor(() => {
        const el = document.querySelector('div[role="status"][aria-live="off"]');
        expect(el).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
        return el as HTMLElement;
      });
      expect(toastContainer).toHaveAttribute('aria-live', 'off');

      // Advance 2s (4s remaining), then hover -> timer pauses
      act(() => {
        jest.advanceTimersByTime(2_000);
      });
      fireEvent.mouseEnter(toastContainer);

      // Even after 10s hovered, toast remains visible
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      expect(document.querySelector('div[role="status"][aria-live="off"]')).toBeInTheDocument();

      // Also focus the close button, then mouse leaves -> still paused because focus is inside
      const closeButton = within(toastContainer).getByRole('button', { name: 'Đóng' });
      fireEvent.focus(closeButton);
      fireEvent.mouseLeave(toastContainer);
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      expect(document.querySelector('div[role="status"][aria-live="off"]')).toBeInTheDocument();

      // Blur focus outside toast -> remaining 4s resumes
      fireEvent.blur(closeButton, { relatedTarget: document.body });
      act(() => {
        jest.advanceTimersByTime(3_500);
      });
      expect(document.querySelector('div[role="status"][aria-live="off"]')).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(600);
      });
      expect(document.querySelector('div[role="status"][aria-live="off"]')).not.toBeInTheDocument();

      // Trigger another toast and dismiss immediately via close button
      await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));
      const secondContainer = await waitFor(() => {
        const el = document.querySelector('div[role="status"][aria-live="off"]');
        expect(el).toBeInTheDocument();
        return el as HTMLElement;
      });
      await user.click(within(secondContainer).getByRole('button', { name: 'Đóng' }));
      expect(document.querySelector('div[role="status"][aria-live="off"]')).not.toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('announces successful callNext, recall, serve, complete, and no-show transitions politely', async () => {
    const user = userEvent.setup();
    mockedCallNext.mockResolvedValueOnce(makeTicketResponse({ id: 't-new', ticketCode: 'D-002' }));
    mockedRecall.mockResolvedValueOnce(makeTicketResponse({ id: 't-call-2', ticketCode: 'B-002' }));
    mockedServe.mockResolvedValueOnce(
      makeTicketResponse({ id: 't-call-2', ticketCode: 'B-002', status: 'SERVING' })
    );
    mockedComplete.mockResolvedValueOnce(
      makeTicketResponse({ id: 't-serve-1', ticketCode: 'C-001', status: 'COMPLETED' })
    );
    mockedNoShow.mockResolvedValueOnce(
      makeTicketResponse({ id: 't-call-1', ticketCode: 'B-001', status: 'NO_SHOW' })
    );

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servicePoints: [makeServicePoint()],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterLabel: 'Quầy 02',
            calledAt: '2026-12-20T09:50:00.000Z',
            recallCount: 3,
            version: 4,
          }),
          makeTicket({
            id: 't-call-2',
            ticketCode: 'B-002',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterLabel: 'Quầy 02',
            version: 5,
          }),
        ],
      },
    });

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <TooltipProvider delayDuration={0} disableHoverableContent={false}>
          <LiveAnnouncerProvider politeQueueDelayMs={0}>
            <NuqsTestingAdapter searchParams="?serviceId=svc-1" hasMemory>
              <CounterConsole tenantCode="pk-alpha" userId="user-1" />
            </NuqsTestingAdapter>
          </LiveAnnouncerProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    await screen.findByTestId('calling-column');
    const politeRegion = document.querySelector('[data-live-announcer="polite"]');

    // 1. callNextTicket
    await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 02');
    await user.click(screen.getByRole('button', { name: /Gọi số tiếp theo/i }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã gọi phiếu D-002 đến Quầy 02.');
    });

    // 2. recallTicket
    const callCard2 = screen.getByTestId('calling-card-t-call-2');
    await user.click(within(callCard2).getByRole('button', { name: 'Gọi lại' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã gọi lại phiếu B-002.');
    });

    // 3. serveTicket
    await user.click(within(callCard2).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đang phục vụ phiếu B-002.');
    });

    // 4. completeTicket
    const serveCard = screen.getByTestId('serving-card-t-serve-1');
    await user.click(within(serveCard).getByRole('button', { name: 'Hoàn thành' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã hoàn thành phiếu C-001.');
    });

    // 5. markTicketNoShow
    const callCard1 = screen.getByTestId('calling-card-t-call-1');
    await user.click(within(callCard1).getByRole('button', { name: 'Vắng mặt' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận vắng mặt' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã đánh dấu vắng mặt phiếu B-001.');
    });
  });

  it('announces SERVING ticket selection politely through LiveAnnouncerProvider and respects shortcutsEnabled', async () => {
    const user = userEvent.setup();
    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        servingTickets: [
          makeTicket({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Bác sĩ Lan',
            version: 7,
          }),
          makeTicket({
            id: 't-serve-2',
            ticketCode: 'C-002',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Phòng 201',
            version: 3,
          }),
        ],
      },
    });

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <TooltipProvider delayDuration={0} disableHoverableContent={false}>
          <LiveAnnouncerProvider politeQueueDelayMs={0}>
            <NuqsTestingAdapter searchParams="?serviceId=svc-1" hasMemory>
              <CounterConsole tenantCode="pk-alpha" userId="user-1" />
            </NuqsTestingAdapter>
          </LiveAnnouncerProvider>
        </TooltipProvider>
      </QueryClientProvider>
    );

    const firstCard = await screen.findByTestId('serving-card-t-serve-1');
    const secondCard = await screen.findByTestId('serving-card-t-serve-2');
    const politeRegion = document.querySelector('[data-live-announcer="polite"]');

    // With shortcuts enabled, announces ticket code + Alt+C hint
    await user.click(within(secondCard).getByRole('button', { name: 'Chọn phiếu C-002' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã chọn phiếu C-002, nhấn Alt+C để hoàn thành');
    });

    // Clicking the already-selected card does not emit duplicate announcement text
    await user.click(within(secondCard).getByRole('button', { name: 'Chọn phiếu C-002' }));
    expect(politeRegion?.textContent).toBe('Đã chọn phiếu C-002, nhấn Alt+C để hoàn thành');

    // Disable keyboard shortcuts and select the first serving card -> omits shortcut hint
    await user.click(screen.getByTestId('toggle-shortcuts-button'));
    await user.click(within(firstCard).getByRole('button', { name: 'Chọn phiếu C-001' }));
    await waitFor(() => {
      expect(politeRegion).toHaveTextContent('Đã chọn phiếu C-001');
    });
    expect(politeRegion?.textContent).toBe('Đã chọn phiếu C-001');
  });

  it('isolates per-second serving and countdown ticks, pauses hidden-tab timers, and syncs on return to visible', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));

    let visibility: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [],
        servingTickets: [
          makeTicket({
            id: 't-serve-1',
            ticketCode: 'C-001',
            status: 'SERVING',
            counterStaffId: 'cs-1',
            counterStaffName: 'Lê Minh',
            providerName: 'Bác sĩ Lan',
            version: 7,
            servedAt: '2026-12-20 09:59:30',
          }),
        ],
        completedTickets: [],
      },
    });
    mockedFetchSnapshot.mockImplementation(async (serviceId) => ({
      ...currentSnapshot,
      serverTimeUtc: new Date(Date.now()).toISOString(),
      board: {
        ...currentSnapshot.board,
        serviceId: serviceId ?? currentSnapshot.board.serviceId,
        waitingTickets: [...currentSnapshot.board.waitingTickets],
        callingTickets: [...currentSnapshot.board.callingTickets],
        servingTickets: [...currentSnapshot.board.servingTickets],
        completedTickets: [...currentSnapshot.board.completedTickets],
      },
      appointments: [...currentSnapshot.appointments],
      tickets: [...currentSnapshot.tickets],
    }));

    renderConsole();
    await screen.findByTestId('serving-card-t-serve-1');

    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 10s');
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('00:30');

    // Advance 3 seconds while visible: both leaf timers tick every second
    for (let second = 0; second < 3; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
    }
    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 7s');
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('00:33');
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    // Hide tab for 10 seconds: timers pause and no background polling occurs
    visibility = 'hidden';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    for (let second = 0; second < 10; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
    }
    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 7s');
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('00:33');
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    // Return to visible: timers sync immediately and snapshot refetches
    visibility = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('refresh-countdown')).toHaveTextContent('Làm mới sau 10s');
    expect(screen.getByTestId('serving-elapsed-t-serve-1')).toHaveTextContent('00:43');
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
  });

  it('unlocks the Vắng mặt button promptly when a CALLING ticket reaches the 3-minute gate', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T10:02:55.000Z'));

    currentSnapshot = makeSnapshot({
      board: {
        ...makeSnapshot().board,
        waitingTickets: [],
        callingTickets: [
          makeTicket({
            id: 't-call-1',
            ticketCode: 'B-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            version: 4,
            recallCount: 0,
            calledAt: '2026-12-20 10:00:00',
          }),
        ],
        servingTickets: [],
        completedTickets: [],
      },
    });
    mockedFetchSnapshot.mockImplementation(async (serviceId) => ({
      ...currentSnapshot,
      serverTimeUtc: new Date(Date.now()).toISOString(),
      board: {
        ...currentSnapshot.board,
        serviceId: serviceId ?? currentSnapshot.board.serviceId,
        waitingTickets: [...currentSnapshot.board.waitingTickets],
        callingTickets: [...currentSnapshot.board.callingTickets],
        servingTickets: [...currentSnapshot.board.servingTickets],
        completedTickets: [...currentSnapshot.board.completedTickets],
      },
      appointments: [...currentSnapshot.appointments],
      tickets: [...currentSnapshot.tickets],
    }));

    renderConsole();
    const card = await screen.findByTestId('calling-card-t-call-1');
    const noShowButton = within(card).getByRole('button', { name: 'Vắng mặt' });
    expect(noShowButton).toHaveAttribute('aria-disabled', 'true');

    // Advance 5.1s (well before the 15s coarse clock tick) -> targeted unlock fires
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_100);
    });
    expect(
      within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', { name: 'Vắng mặt' })
    ).not.toHaveAttribute('aria-disabled', 'true');
  });

  describe('Consensual Service Point Reassignment and Immediate Intake', () => {
    it('preserves appointed providerId on serve, surfaces recovery after 409 QUEUE_010, and reassigns with consent and reason', async () => {
      const user = userEvent.setup();
      const appointedCall = makeTicket({
        id: 't-call-app',
        ticketCode: 'B-010',
        status: 'CALLING',
        customerType: 'APPOINTMENT',
        counterStaffId: 'cs-1',
        counterStaffName: 'Lê Minh',
        counterLabel: 'Quầy 02',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        version: 4,
      });

      currentSnapshot = makeSnapshot({
        board: {
          workDate: '2026-12-20',
          serviceId: 'svc-1',
          waitingTickets: [],
          callingTickets: [appointedCall],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [
            makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: true }),
            makeServicePoint({
              staffId: 'sp-minh',
              staffCode: 'SP-02',
              fullName: 'Bác sĩ Minh',
              available: true,
            }),
          ],
        },
        tickets: [
          makeTicketResponse({
            id: 't-call-app',
            ticketCode: 'B-010',
            status: 'CALLING',
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
            appointmentId: 'apt-1',
            version: 4,
          }),
        ],
      });

      mockedServe.mockRejectedValueOnce(
        makeApiError(409, 'QUEUE_010', 'Chuyên viên được chọn hiện không khả dụng.')
      );
      mockedReassign.mockImplementationOnce(async () => {
        currentSnapshot = makeSnapshot({
          board: {
            ...currentSnapshot.board,
            callingTickets: [
              {
                ...appointedCall,
                providerId: 'sp-minh',
                providerName: 'Bác sĩ Minh',
                version: 5,
              },
            ],
            servicePoints: [
              makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
              makeServicePoint({
                staffId: 'sp-minh',
                staffCode: 'SP-02',
                fullName: 'Bác sĩ Minh',
                available: true,
              }),
            ],
          },
          tickets: [
            makeTicketResponse({
              id: 't-call-app',
              ticketCode: 'B-010',
              status: 'CALLING',
              customerType: 'APPOINTMENT',
              providerId: 'sp-minh',
              providerName: 'Bác sĩ Minh',
              appointmentId: 'apt-1',
              version: 5,
            }),
          ],
        });
        return makeTicketResponse({
          id: 't-call-app',
          ticketCode: 'B-010',
          status: 'CALLING',
          customerType: 'APPOINTMENT',
          providerId: 'sp-minh',
          providerName: 'Bác sĩ Minh',
          appointmentId: 'apt-1',
          version: 5,
        });
      });

      renderConsole();
      const card = await screen.findByTestId('calling-card-t-call-app');
      await user.click(within(card).getByRole('button', { name: 'Tiếp nhận phục vụ' }));

      await waitFor(() => {
        expect(mockedServe).toHaveBeenCalledWith('t-call-app', {
          expectedVersion: 4,
          providerId: 'sp-lan',
        });
      });

      const banner = await screen.findByTestId('action-error-banner');
      expect(banner).toHaveTextContent('Điểm phục vụ được chọn hiện không khả dụng.');

      const callsBeforeReassign = mockedFetchSnapshot.mock.calls.length;
      await user.click(within(banner).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Điểm phục vụ');
      expect(dialog.textContent).not.toMatch(/Specialist|Provider|Chuyên viên/i);

      const confirmReassign = screen.getByTestId('confirm-reassign-button');
      const confirmImmediate = screen.getByTestId('confirm-immediate-intake-button');
      expect(confirmReassign).toBeDisabled();
      expect(confirmImmediate).toBeDisabled();

      // Suppresses console shortcuts while dialog is open
      await user.keyboard('{Alt>}s{/Alt}');
      expect(mockedServe).toHaveBeenCalledTimes(1);

      await user.click(within(dialog).getByRole('radio', { name: /Bác sĩ Minh/i }));
      expect(confirmReassign).toBeDisabled();

      await user.type(
        within(dialog).getByLabelText(/Lý do chuyển Điểm phục vụ/i),
        'Khách đồng ý đổi sang Bác sĩ Minh'
      );
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Khách hàng đã đồng ý chuyển Điểm phục vụ phụ trách',
        })
      );

      expect(confirmReassign).toBeEnabled();
      expect(confirmImmediate).toBeEnabled();

      await user.click(confirmReassign);

      await waitFor(() => {
        expect(mockedReassign).toHaveBeenCalledWith('t-call-app', {
          providerId: 'sp-minh',
          reason: 'Khách đồng ý đổi sang Bác sĩ Minh',
          expectedVersion: 4,
        });
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBeforeReassign);
      });
      await waitFor(() => {
        expect(
          within(screen.getByTestId('calling-card-t-call-app')).getByText('Đặt hẹn: Bác sĩ Minh')
        ).toBeInTheDocument();
      });
      expect(screen.getByTestId('service-point-sp-minh')).toHaveAttribute(
        'data-state',
        'committed'
      );
    });

    it('reassigns a blocked appointed WAITING ticket to pooled auto-routing and refreshes the board', async () => {
      const user = userEvent.setup();
      const waitingAppointed = makeTicket({
        id: 't-wait-app',
        ticketCode: 'D-010',
        status: 'WAITING',
        customerType: 'APPOINTMENT',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        callEligible: false,
        callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
        version: 3,
      });

      currentSnapshot = makeSnapshot({
        board: {
          workDate: '2026-12-20',
          serviceId: 'svc-1',
          waitingTickets: [waitingAppointed],
          callingTickets: [],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [
            makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
          ],
        },
        tickets: [
          makeTicketResponse({
            id: 't-wait-app',
            ticketCode: 'D-010',
            status: 'WAITING',
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
            appointmentId: 'apt-10',
            version: 3,
          }),
        ],
      });

      mockedReassign.mockImplementationOnce(async () => {
        currentSnapshot = makeSnapshot({
          board: {
            ...currentSnapshot.board,
            waitingTickets: [
              {
                ...waitingAppointed,
                providerId: null,
                providerName: null,
                callEligible: true,
                callIneligibilityReason: null,
                version: 4,
              },
            ],
          },
          tickets: [
            makeTicketResponse({
              id: 't-wait-app',
              ticketCode: 'D-010',
              status: 'WAITING',
              customerType: 'APPOINTMENT',
              providerId: null,
              providerName: null,
              appointmentId: 'apt-10',
              version: 4,
            }),
          ],
        });
        return makeTicketResponse({
          id: 't-wait-app',
          ticketCode: 'D-010',
          status: 'WAITING',
          customerType: 'APPOINTMENT',
          providerId: null,
          providerName: null,
          appointmentId: 'apt-10',
          version: 4,
        });
      });

      renderConsole();
      const card = await screen.findByTestId('waiting-card-t-wait-app');
      await user.click(within(card).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

      const dialog = await screen.findByRole('dialog');
      // No eligible Service Point is idle -> Immediate Intake disabled with note
      await user.click(within(dialog).getByRole('radio', { name: /Tự động cân bằng/i }));
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Khách hàng đã đồng ý chuyển Điểm phục vụ phụ trách',
        })
      );
      expect(screen.getByTestId('confirm-immediate-intake-button')).toBeDisabled();
      expect(screen.getByTestId('confirm-reassign-button')).toBeEnabled();

      await user.click(screen.getByTestId('confirm-reassign-button'));
      await waitFor(() => {
        expect(mockedReassign).toHaveBeenCalledWith('t-wait-app', {
          autoRoute: true,
          expectedVersion: 3,
        });
      });
      await waitFor(() => {
        expect(screen.getByTestId('waiting-card-t-wait-app')).toHaveAttribute(
          'data-locked',
          'false'
        );
      });
    });

    it('admits a blocked appointed CALLING ticket via Immediate Intake and syncs Kanban, dock, and Active Desk strip', async () => {
      const user = userEvent.setup();
      writeCounterLocalClaim('pk-alpha', 'user-1', {
        ticketId: 't-call-app',
        counterStaffId: 'cs-1',
      });
      const appointedCall = makeTicket({
        id: 't-call-app',
        ticketCode: 'B-020',
        status: 'CALLING',
        customerType: 'APPOINTMENT',
        counterStaffId: 'cs-1',
        counterStaffName: 'Lê Minh',
        counterLabel: 'Quầy 02',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        version: 6,
      });

      currentSnapshot = makeSnapshot({
        board: {
          workDate: '2026-12-20',
          serviceId: 'svc-1',
          waitingTickets: [],
          callingTickets: [appointedCall],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [
            makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
            makeServicePoint({
              staffId: 'sp-minh',
              staffCode: 'SP-02',
              fullName: 'Bác sĩ Minh',
              available: true,
            }),
          ],
        },
        tickets: [
          makeTicketResponse({
            id: 't-call-app',
            ticketCode: 'B-020',
            status: 'CALLING',
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
            appointmentId: 'apt-20',
            version: 6,
          }),
        ],
      });

      mockedImmediateIntake.mockImplementationOnce(async () => {
        currentSnapshot = makeSnapshot({
          board: {
            workDate: '2026-12-20',
            serviceId: 'svc-1',
            waitingTickets: [],
            callingTickets: [],
            servingTickets: [
              {
                ...appointedCall,
                status: 'SERVING',
                providerId: 'sp-minh',
                providerName: 'Bác sĩ Minh',
                servedAt: '2026-12-20 10:05:00',
                version: 7,
              },
            ],
            completedTickets: [],
            servicePoints: [
              makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
              makeServicePoint({
                staffId: 'sp-minh',
                staffCode: 'SP-02',
                fullName: 'Bác sĩ Minh',
                busyServingCount: 1,
                available: false,
              }),
            ],
          },
          tickets: [
            makeTicketResponse({
              id: 't-call-app',
              ticketCode: 'B-020',
              status: 'SERVING',
              customerType: 'APPOINTMENT',
              providerId: 'sp-minh',
              providerName: 'Bác sĩ Minh',
              appointmentId: 'apt-20',
              version: 7,
            }),
          ],
        });
        return makeTicketResponse({
          id: 't-call-app',
          ticketCode: 'B-020',
          status: 'SERVING',
          customerType: 'APPOINTMENT',
          providerId: 'sp-minh',
          providerName: 'Bác sĩ Minh',
          appointmentId: 'apt-20',
          version: 7,
        });
      });

      renderConsole();
      const card = await screen.findByTestId('calling-card-t-call-app');
      await user.type(screen.getByLabelText('Quầy phục vụ'), 'Quầy 05');
      await user.click(within(card).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('radio', { name: /Bác sĩ Minh/i }));
      await user.type(
        within(dialog).getByLabelText(/Lý do chuyển Điểm phục vụ/i),
        'Bác sĩ Lan bận kéo dài'
      );
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Khách hàng đã đồng ý chuyển Điểm phục vụ phụ trách',
        })
      );
      await user.click(screen.getByTestId('confirm-immediate-intake-button'));

      await waitFor(() => {
        expect(mockedImmediateIntake).toHaveBeenCalledWith('t-call-app', {
          providerId: 'sp-minh',
          reason: 'Bác sĩ Lan bận kéo dài',
          counterLabel: 'Quầy 05',
          expectedVersion: 6,
        });
      });

      await waitFor(() => {
        expect(screen.getByTestId('serving-card-t-call-app')).toBeInTheDocument();
      });
      expect(screen.queryByTestId('calling-card-t-call-app')).not.toBeInTheDocument();
      expect(screen.getByTestId('active-ticket-spotlight')).toHaveAttribute(
        'data-spotlight-status',
        'SERVING'
      );
      expect(screen.getByTestId('active-ticket-spotlight')).toHaveTextContent(
        'Điểm phục vụ: Bác sĩ Minh'
      );
      expect(screen.getByTestId('service-point-sp-minh')).toHaveAttribute(
        'data-state',
        'committed'
      );
      expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
    });

    it('keeps dialog open and refreshes eligible Service Points on 409 QUEUE_010 during reassignment', async () => {
      const user = userEvent.setup();
      const waitingAppointed = makeTicket({
        id: 't-wait-conflict',
        ticketCode: 'D-030',
        status: 'WAITING',
        customerType: 'APPOINTMENT',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        callEligible: false,
        callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
        version: 2,
      });

      currentSnapshot = makeSnapshot({
        board: {
          workDate: '2026-12-20',
          serviceId: 'svc-1',
          waitingTickets: [waitingAppointed],
          callingTickets: [],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [
            makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
            makeServicePoint({
              staffId: 'sp-minh',
              staffCode: 'SP-02',
              fullName: 'Bác sĩ Minh',
              available: true,
            }),
          ],
        },
        tickets: [
          makeTicketResponse({
            id: 't-wait-conflict',
            ticketCode: 'D-030',
            status: 'WAITING',
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
            version: 2,
          }),
        ],
      });

      mockedReassign.mockRejectedValueOnce(
        makeApiError(409, 'QUEUE_010', 'Chuyên viên đã chọn vừa nhận khách khác.')
      );

      renderConsole();
      const card = await screen.findByTestId('waiting-card-t-wait-conflict');
      await user.click(within(card).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('radio', { name: /Bác sĩ Minh/i }));
      await user.type(within(dialog).getByLabelText(/Lý do chuyển Điểm phục vụ/i), 'Ghi chú');
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Khách hàng đã đồng ý chuyển Điểm phục vụ phụ trách',
        })
      );

      const callsBefore = mockedFetchSnapshot.mock.calls.length;
      await user.click(screen.getByTestId('confirm-reassign-button'));

      await waitFor(() => {
        expect(screen.getByTestId('reassignment-dialog-error')).toHaveTextContent(
          'Điểm phục vụ đã chọn vừa nhận khách khác.'
        );
      });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(within(dialog).getByLabelText(/Lý do chuyển Điểm phục vụ/i)).toHaveValue('Ghi chú');
      await waitFor(() => {
        expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
      });
    });

    it('closes dialog, shows conflict banner, and refreshes snapshot on 409 QUEUE_012 stale version', async () => {
      const user = userEvent.setup();
      const waitingAppointed = makeTicket({
        id: 't-wait-stale',
        ticketCode: 'D-040',
        status: 'WAITING',
        customerType: 'APPOINTMENT',
        providerId: 'sp-lan',
        providerName: 'Bác sĩ Lan',
        callEligible: false,
        callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
        version: 2,
      });

      currentSnapshot = makeSnapshot({
        board: {
          workDate: '2026-12-20',
          serviceId: 'svc-1',
          waitingTickets: [waitingAppointed],
          callingTickets: [],
          servingTickets: [],
          completedTickets: [],
          servicePoints: [
            makeServicePoint({ staffId: 'sp-lan', fullName: 'Bác sĩ Lan', available: false }),
          ],
        },
        tickets: [
          makeTicketResponse({
            id: 't-wait-stale',
            ticketCode: 'D-040',
            status: 'WAITING',
            customerType: 'APPOINTMENT',
            providerId: 'sp-lan',
            providerName: 'Bác sĩ Lan',
            version: 2,
          }),
        ],
      });

      mockedReassign.mockRejectedValueOnce(
        makeApiError(409, 'QUEUE_012', 'Phiếu thứ tự đã được thay đổi bởi thao tác khác.')
      );

      renderConsole();
      const card = await screen.findByTestId('waiting-card-t-wait-stale');
      await user.click(within(card).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));

      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('radio', { name: /Tự động cân bằng/i }));
      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Khách hàng đã đồng ý chuyển Điểm phục vụ phụ trách',
        })
      );

      const callsBefore = mockedFetchSnapshot.mock.calls.length;
      await user.click(screen.getByTestId('confirm-reassign-button'));

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      expect(screen.getByTestId('conflict-banner')).toHaveTextContent('Phiếu D-040');
      await waitFor(() => {
        expect(mockedFetchSnapshot.mock.calls.length).toBeGreaterThan(callsBefore);
      });
    });
  });
});
