import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
  lookupAppointment,
} from '@/features/appointments/appointment-api';
import type {
  AppointmentConfirmationData,
  AppointmentStatus,
} from '@/features/appointments/appointment.schema';
import {
  CustomerAuthApiError,
  inspectCustomerSession,
  logoutCustomerSession,
} from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import {
  CUSTOMER_LEDGER_STORAGE_KEY,
  type CustomerLedgerEntry,
  recordLedgerEntry,
} from '@/lib/ledger/customer-ledger';

import { AccountScreen } from './account-screen';

const mockPush = jest.fn();
const mockResetEmailOtpCooldownStore = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

const mockSessionA: CustomerSessionPublic = {
  tenantCode: 'pk-alpha',
  ledgerScope: 'scope-alpha',
  verifiedEmail: 'khach-a@example.vn',
  source: 'otp',
  issuedAt: '2026-12-01T10:00:00.000Z',
  expiresAt: '2099-01-15T10:00:00.000Z',
};

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({
    open,
    onVerified,
  }: {
    open: boolean;
    onVerified: (session: CustomerSessionPublic) => void;
  }) =>
    open ? (
      <div data-testid="email-otp-stub">
        <button type="button" onClick={() => onVerified(mockSessionA)}>
          Xác nhận OTP
        </button>
      </div>
    ) : null,
  resetEmailOtpCooldownStore: () => mockResetEmailOtpCooldownStore(),
}));

jest.mock('@/features/customer-auth/customer-otp-client', () => {
  const actual = jest.requireActual('@/features/customer-auth/customer-otp-client');
  return {
    ...actual,
    inspectCustomerSession: jest.fn(),
    logoutCustomerSession: jest.fn(),
  };
});

jest.mock('@/features/appointments/appointment-api', () => {
  const actual = jest.requireActual('@/features/appointments/appointment-api');
  return {
    ...actual,
    fetchAppointmentConfirmation: jest.fn(),
    lookupAppointment: jest.fn(),
  };
});

const mockInspectSession = jest.mocked(inspectCustomerSession);
const mockLogout = jest.mocked(logoutCustomerSession);
const mockFetchConfirmation = jest.mocked(fetchAppointmentConfirmation);
const mockLookupAppointment = jest.mocked(lookupAppointment);

function makeEntry(overrides: Partial<CustomerLedgerEntry> = {}): CustomerLedgerEntry {
  return {
    appointmentCode: 'APT-20261212-0001',
    tenantCode: 'pk-alpha',
    serviceName: 'Khám tổng quát',
    workDate: '2026-12-12',
    slotStart: '08:00',
    slotEnd: '08:30',
    createdAt: new Date().toISOString(),
    bookedFor: 'self',
    ...overrides,
  };
}

function makeConfirmation(
  appointmentCode: string,
  status: AppointmentStatus = 'CONFIRMED'
): AppointmentConfirmationData {
  return {
    appointment: {
      appointmentCode,
      status,
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: '2026-12-12',
      slotStart: '08:00',
      slotEnd: '08:30',
      customerPhoneMasked: '**** 5678',
      hasCustomerEmail: true,
      canModify: true,
      checkInWindow: { opensAt: '07:45', closesAt: '08:10' },
    },
    qrReveal: { immediate: true },
  };
}

function renderScreen(
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
) {
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <AccountScreen tenantSlug="pk-alpha" tenantName="Phòng khám Alpha" />
      </QueryClientProvider>
    ),
    queryClient,
  };
}

describe('AccountScreen', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockResetEmailOtpCooldownStore.mockReset();
    mockInspectSession.mockReset();
    mockLogout.mockReset();
    mockFetchConfirmation.mockReset();
    mockLookupAppointment.mockReset();
  });

  it('auto-syncs only the active Tenant ledger and renders live statuses', async () => {
    recordLedgerEntry('scope-alpha', makeEntry({ appointmentCode: 'APT-A1' }));
    recordLedgerEntry(
      'scope-alpha',
      makeEntry({ appointmentCode: 'APT-A2', serviceName: 'Tư vấn dinh dưỡng' })
    );
    recordLedgerEntry(
      'scope-beta',
      makeEntry({
        appointmentCode: 'APT-B1',
        tenantCode: 'pk-beta',
        serviceName: 'Dịch vụ Tenant B',
      })
    );
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockImplementation(async ({ appointmentCode }) =>
      makeConfirmation(appointmentCode)
    );

    renderScreen();

    expect(await screen.findAllByText('Đã xác nhận')).toHaveLength(2);
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Tư vấn dinh dưỡng')).toBeInTheDocument();
    expect(screen.queryByText('Dịch vụ Tenant B')).not.toBeInTheDocument();
    expect(mockFetchConfirmation).toHaveBeenCalledTimes(2);
    expect(mockInspectSession).toHaveBeenCalledWith('pk-alpha');
  });

  it('falls back to a neutral stale state and retries without navigating', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry({ appointmentCode: 'APT-A1' }));
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.',
      })
    );

    renderScreen();

    expect(await screen.findByText('Không thể đồng bộ trạng thái')).toBeInTheDocument();
    const retryButton = screen.getByRole('button', { name: 'Thử đồng bộ lại' });
    retryButton.focus();
    await user.keyboard('{Enter}');
    expect(mockPush).not.toHaveBeenCalled();

    mockFetchConfirmation.mockResolvedValueOnce({
      appointment: {
        ...makeConfirmation('APT-A1').appointment,
        workDate: '2026-12-20',
        slotStart: '14:00',
        slotEnd: '14:30',
      },
      qrReveal: { immediate: true },
    });

    await user.click(screen.getByRole('button', { name: 'Thử đồng bộ lại' }));

    expect(mockPush).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(mockFetchConfirmation).toHaveBeenCalledTimes(3);
    });
    expect(await screen.findByText('Đã xác nhận')).toBeInTheDocument();
    expect(screen.getByText(/20\/12\/2026/)).toBeInTheDocument();
    expect(screen.getByText('14:00 - 14:30')).toBeInTheDocument();
  });

  it('shows the empty device copy and auto-expands the lookup panel', async () => {
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });

    renderScreen();

    expect(await screen.findByText('Chưa có lịch hẹn nào trên thiết bị này.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đặt lịch hẹn' })).toHaveAttribute(
      'href',
      '/pk-alpha/book'
    );
    expect(screen.getByRole('link', { name: 'Xem danh mục dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('button', { name: /Tra cứu lịch hẹn khác/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByLabelText('Mã lịch hẹn')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Danh sách này chỉ gồm lịch hẹn đã đặt trên thiết bị này, không phải toàn bộ lịch sử lịch hẹn.'
      )
    ).toBeInTheDocument();
  });

  it('hides ledger entries for an expired session and shows OTP plus lookup', async () => {
    recordLedgerEntry('scope-alpha', makeEntry());
    mockInspectSession.mockResolvedValue({
      status: 'expired',
      tenantCode: 'pk-alpha',
      session: null,
    });

    renderScreen();

    expect(
      await screen.findByText(
        'Phiên đã hết hạn. Xác minh email để xem lại lịch hẹn trên thiết bị này.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Khám tổng quát')).not.toBeInTheDocument();
    expect(screen.getByTestId('email-otp-stub')).toBeInTheDocument();
    expect(screen.getByLabelText('Mã lịch hẹn')).toBeInTheDocument();
  });

  it('prompts OTP for a missing Tenant session without exposing another Tenant ledger', async () => {
    recordLedgerEntry(
      'scope-beta',
      makeEntry({
        appointmentCode: 'APT-B1',
        tenantCode: 'pk-beta',
        serviceName: 'Dịch vụ Tenant B',
      })
    );
    mockInspectSession.mockResolvedValue({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });

    renderScreen();

    expect(await screen.findByTestId('email-otp-stub')).toBeInTheDocument();
    expect(screen.queryByText('Dịch vụ Tenant B')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Mã lịch hẹn')).toBeInTheDocument();
    expect(mockLogout).not.toHaveBeenCalled();
  });

  it('loads the newly verified Tenant ledger after Email OTP', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry());
    mockInspectSession.mockResolvedValue({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });
    mockFetchConfirmation.mockResolvedValue(makeConfirmation('APT-20261212-0001'));

    renderScreen();

    await user.click(await screen.findByRole('button', { name: 'Xác nhận OTP' }));

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(await screen.findByText('Đã xác nhận')).toBeInTheDocument();
  });

  it('clears Customer sessions and the device ledger while stating Appointments stay active', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry());
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockResolvedValue(makeConfirmation('APT-20261212-0001'));
    mockLogout.mockResolvedValue({ loggedOut: true, scope: 'all', tenantCode: null });

    renderScreen();

    await screen.findByText('Khám tổng quát');
    await user.click(screen.getByRole('button', { name: 'Xóa thiết bị này' }));

    await waitFor(() => {
      expect(mockLogout).toHaveBeenCalledWith({ clearAll: true });
    });
    expect(window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY)).toBeNull();
    expect(mockResetEmailOtpCooldownStore).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(
        'Đã xóa phiên khách hàng và lịch hẹn lưu trên thiết bị này. Lịch hẹn của bạn vẫn hoạt động và không bị hủy.'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Lịch hẹn của bạn vẫn hoạt động và không bị hủy.')).toBeInTheDocument();
  });

  it('keeps the ledger when device clear fails and shows the recovery error', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry());
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockResolvedValue(makeConfirmation('APT-20261212-0001'));
    mockLogout.mockRejectedValue(
      new CustomerAuthApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể đăng xuất lúc này. Vui lòng thử lại sau.',
      })
    );

    renderScreen();

    await screen.findByText('Khám tổng quát');
    await user.click(screen.getByRole('button', { name: 'Xóa thiết bị này' }));

    expect(
      await screen.findByText('Không thể đăng xuất lúc này. Vui lòng thử lại sau.')
    ).toBeInTheDocument();
    expect(window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY)).not.toBeNull();
    expect(mockResetEmailOtpCooldownStore).not.toHaveBeenCalled();
  });

  it('renders a native appointment link and sibling retry button without nested interactive controls', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry({ appointmentCode: 'APT-A1' }));
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể kết nối đến hệ thống tra cứu lịch hẹn. Vui lòng thử lại sau.',
      })
    );

    renderScreen();

    const link = await screen.findByRole('link', {
      name: 'Khám tổng quát — Xem lịch hẹn APT-A1',
    });
    expect(link.getAttribute('aria-label')?.startsWith('Khám tổng quát')).toBe(true);
    const retryButton = await screen.findByRole('button', { name: 'Thử đồng bộ lại' });
    const card = screen.getByTestId('ledger-card-APT-A1');

    expect(card.tagName).toBe('ARTICLE');
    expect(card).not.toHaveAttribute('role');
    expect(card).not.toHaveAttribute('tabindex');
    expect(link.tagName).toBe('A');
    expect(link).toHaveAttribute('href', '/pk-alpha/appointments/APT-A1');
    expect(link.contains(retryButton)).toBe(false);
    expect(retryButton.contains(link)).toBe(false);

    link.focus();
    expect(link).toHaveFocus();
    await user.tab();
    expect(retryButton).toHaveFocus();
  });

  it('toggles the lookup panel manually when the ledger has entries', async () => {
    const user = userEvent.setup();
    recordLedgerEntry('scope-alpha', makeEntry());
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockFetchConfirmation.mockResolvedValue(makeConfirmation('APT-20261212-0001'));

    renderScreen();

    await screen.findByText('Khám tổng quát');
    const toggle = screen.getByRole('button', { name: /Tra cứu lịch hẹn khác/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('resolves a lookup from the account panel and navigates to the confirmation route', async () => {
    const user = userEvent.setup();
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockLookupAppointment.mockResolvedValue(makeConfirmation('APT-20261212-0009'));

    renderScreen();

    await user.type(await screen.findByLabelText('Mã lịch hẹn'), 'APT-20261212-0009');
    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Tra cứu lịch hẹn' }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/pk-alpha/appointments/APT-20261212-0009');
    });
  });

  it('shows a session error and retries inspection on demand', async () => {
    const user = userEvent.setup();
    mockInspectSession.mockRejectedValueOnce(
      new CustomerAuthApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.',
      })
    );
    mockInspectSession.mockResolvedValueOnce({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });

    renderScreen();

    expect(
      await screen.findByText('Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.')
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByTestId('email-otp-stub')).toBeInTheDocument();
    expect(mockInspectSession).toHaveBeenCalledTimes(2);
  });

  it('cancels in-flight queries and empties the shared QueryClient cache after device clear succeeds', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(
      ['appointments', 'confirmation', 'pk-alpha', 'APT-20261212-0001'],
      makeConfirmation('APT-20261212-0001')
    );
    queryClient.setQueryData(['booking', 'pk-alpha', 'customer-session'], {
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    const cancelQueriesSpy = jest.spyOn(queryClient, 'cancelQueries');
    const clearSpy = jest.spyOn(queryClient, 'clear');

    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockLogout.mockResolvedValue({ loggedOut: true, scope: 'all', tenantCode: null });

    renderScreen(queryClient);

    await screen.findByText('Chưa có lịch hẹn nào trên thiết bị này.');
    await user.click(screen.getByRole('button', { name: 'Xóa thiết bị này' }));

    await waitFor(() => {
      expect(clearSpy).toHaveBeenCalledTimes(1);
    });
    expect(cancelQueriesSpy).toHaveBeenCalledTimes(1);
    expect(
      queryClient.getQueryData(['appointments', 'confirmation', 'pk-alpha', 'APT-20261212-0001'])
    ).toBeUndefined();
    expect(queryClient.getQueryData(['booking', 'pk-alpha', 'customer-session'])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('does not clear the shared QueryClient cache when device clear fails', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData(['booking', 'pk-alpha', 'customer-session'], {
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    const cancelQueriesSpy = jest.spyOn(queryClient, 'cancelQueries');
    const clearSpy = jest.spyOn(queryClient, 'clear');

    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: mockSessionA,
    });
    mockLogout.mockRejectedValue(
      new CustomerAuthApiError({
        status: 503,
        errorCode: 'SYS_001',
        message: 'Không thể đăng xuất lúc này. Vui lòng thử lại sau.',
      })
    );

    renderScreen(queryClient);

    await screen.findByText('Chưa có lịch hẹn nào trên thiết bị này.');
    await user.click(screen.getByRole('button', { name: 'Xóa thiết bị này' }));

    expect(
      await screen.findByText('Không thể đăng xuất lúc này. Vui lòng thử lại sau.')
    ).toBeInTheDocument();
    expect(cancelQueriesSpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(['booking', 'pk-alpha', 'customer-session'])).toBeDefined();
  });
});
