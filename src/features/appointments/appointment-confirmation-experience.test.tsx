import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { inspectCustomerSession } from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import {
  CUSTOMER_LEDGER_STORAGE_KEY,
  readLedgerEntries,
  recordLedgerEntry,
} from '@/lib/ledger/customer-ledger';

import {
  AppointmentApiError,
  cancelAppointment,
  fetchAppointmentConfirmation,
  lookupAppointment,
} from './appointment-api';
import { AppointmentConfirmationExperience } from './appointment-confirmation-experience';
import type { AppointmentConfirmationData, AppointmentPublic } from './appointment.schema';

jest.mock('./appointment-api', () => {
  const actual = jest.requireActual('./appointment-api');
  return {
    ...actual,
    fetchAppointmentConfirmation: jest.fn(),
    lookupAppointment: jest.fn(),
    cancelAppointment: jest.fn(),
  };
});

interface OtpStubProps {
  open: boolean;
  onVerified: (session: CustomerSessionPublic) => void | Promise<void>;
}

jest.mock('@/features/customer-auth/email-otp-sheet', () => ({
  EmailOtpSheet: ({ open, onVerified }: OtpStubProps) =>
    open ? (
      <div data-testid="email-otp-stub">
        <button
          type="button"
          onClick={() => {
            void onVerified({
              tenantCode: 'pk-alpha',
              ledgerScope: 'scope-1',
              verifiedEmail: 'guest@example.vn',
              source: 'otp',
              issuedAt: '2026-12-01T10:00:00.000Z',
              expiresAt: '2099-01-15T10:00:00.000Z',
            });
          }}
        >
          OTP verified
        </button>
      </div>
    ) : null,
}));

jest.mock('@/features/customer-auth/customer-otp-client', () => {
  const actual = jest.requireActual('@/features/customer-auth/customer-otp-client');
  return {
    ...actual,
    inspectCustomerSession: jest.fn(),
  };
});

jest.mock('./reschedule-slot-picker', () => ({
  RescheduleSlotPicker: ({
    open,
    onRescheduled,
    appointment,
  }: {
    open: boolean;
    appointment: AppointmentPublic;
    onRescheduled: (updated: AppointmentPublic) => void;
  }) =>
    open ? (
      <div data-testid="reschedule-sheet-stub">
        <button
          type="button"
          onClick={() =>
            onRescheduled({
              ...appointment,
              workDate: '2026-01-20',
              slotStart: '14:00',
              slotEnd: '14:30',
            })
          }
        >
          Confirm reschedule stub
        </button>
      </div>
    ) : null,
}));

const mockFetchConfirmation = jest.mocked(fetchAppointmentConfirmation);
const mockLookup = jest.mocked(lookupAppointment);
const mockCancel = jest.mocked(cancelAppointment);
const mockInspectSession = jest.mocked(inspectCustomerSession);

const confirmationData: AppointmentConfirmationData = {
  appointment: {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    requestedProviderId: 'staff-lan',
    requestedProviderName: 'BS. Nguyễn Thị Lan',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
  },
  qrReveal: { immediate: true },
};

function renderExperience(
  overrides: Partial<Parameters<typeof AppointmentConfirmationExperience>[0]> = {},
  queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })
) {
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <AppointmentConfirmationExperience
          tenantSlug="pk-alpha"
          appointmentCode="APT-20261211-0007"
          tenantName="Phòng khám Alpha"
          onSendOtp={jest.fn()}
          onVerifyOtp={jest.fn()}
          {...overrides}
        />
      </QueryClientProvider>
    ),
    queryClient,
  };
}

describe('AppointmentConfirmationExperience', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockFetchConfirmation.mockReset();
    mockLookup.mockReset();
    mockCancel.mockReset();
    mockInspectSession.mockReset();
    mockInspectSession.mockResolvedValue({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });
  });

  it('loads the confirmation card with mounted actions and Widget-safe chrome', async () => {
    mockFetchConfirmation.mockResolvedValue(confirmationData);
    renderExperience({
      presentation: 'widget',
      actions: <button type="button">Hủy lịch hẹn</button>,
    });

    expect(screen.getByRole('status')).toHaveTextContent('Đang tải thông tin lịch hẹn...');
    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('BS. Nguyễn Thị Lan')).toBeInTheDocument();
    expect(screen.getByText('Hủy lịch hẹn')).toBeInTheDocument();
    expect(screen.queryByText('Tra cứu lịch hẹn khác')).not.toBeInTheDocument();
    expect(mockFetchConfirmation).toHaveBeenCalledWith(
      {
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
      },
      expect.any(AbortSignal)
    );
  });

  it('shows a one-time post-create banner and lets the Customer dismiss it', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation.mockResolvedValue(confirmationData);
    renderExperience({ showCreatedBanner: true });

    expect(await screen.findByText('Đặt lịch thành công')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Đóng thông báo đặt lịch thành công' }));
    expect(screen.queryByText('Đặt lịch thành công')).not.toBeInTheDocument();
  });

  it('verifies a direct link through Email OTP and reveals the card without a phone prompt', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 401,
          errorCode: 'SYS_001',
          message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
          requiresVerification: true,
        })
      )
      .mockResolvedValueOnce(confirmationData);

    renderExperience();

    expect(await screen.findByTestId('email-otp-stub')).toBeInTheDocument();
    expect(screen.getByText('Xác minh để xem chi tiết lịch hẹn.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'OTP verified' }));

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(mockFetchConfirmation).toHaveBeenCalledTimes(2);
  });

  it('falls back to code-and-phone verification for email-less or expired-session links', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 401,
        errorCode: 'SYS_001',
        message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
        requiresVerification: true,
      })
    );
    mockLookup.mockResolvedValueOnce(confirmationData);

    renderExperience();

    await screen.findByTestId('email-otp-stub');
    await user.click(
      screen.getByRole('button', { name: 'Xác minh bằng mã lịch hẹn và số điện thoại' })
    );

    expect(screen.queryByTestId('email-otp-stub')).not.toBeInTheDocument();
    expect(screen.getAllByText('APT-20261211-0007').length).toBeGreaterThan(0);

    await user.type(screen.getByLabelText('Số điện thoại'), '0912345678');
    await user.click(screen.getByRole('button', { name: 'Xem lịch hẹn' }));

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(mockLookup).toHaveBeenCalledWith({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });
  });

  it('renders a generic not-found state with a lookup link', async () => {
    mockFetchConfirmation.mockRejectedValue(
      new AppointmentApiError({
        status: 404,
        errorCode: 'SYS_001',
        message:
          'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.',
      })
    );

    renderExperience();

    expect(await screen.findByText('Không tìm thấy lịch hẹn')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Tra cứu lịch hẹn khác' });
    expect(link).toHaveAttribute('href', '/pk-alpha/appointments/lookup');
  });

  it('surfaces dynamic 429 seconds and retries on demand', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation
      .mockRejectedValueOnce(
        new AppointmentApiError({
          status: 429,
          errorCode: 'SYS_001',
          message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 18 giây.',
          retryAfterSeconds: 18,
        })
      )
      .mockResolvedValueOnce(confirmationData);

    renderExperience();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Vui lòng thử lại sau 18 giây.');
    expect(alert.textContent).not.toMatch(/SYS_\d{3}/);

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    });
    expect(mockFetchConfirmation).toHaveBeenCalledTimes(2);
  });

  it('mounts default Cancel and Reschedule controls only when canModify is true and updates card status after cancel', async () => {
    const user = userEvent.setup();
    mockFetchConfirmation.mockResolvedValueOnce(confirmationData);
    mockCancel.mockResolvedValueOnce({
      ...confirmationData.appointment,
      status: 'CANCELLED',
      canModify: false,
    });

    renderExperience();

    expect(await screen.findByRole('button', { name: 'Đổi lịch hẹn' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hủy lịch hẹn' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));

    expect(await screen.findByText('Đã hủy lịch hẹn thành công.')).toBeInTheDocument();
    expect(screen.getByText('Đã hủy')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy lịch hẹn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đổi lịch hẹn' })).not.toBeInTheDocument();
  });

  it('consumes and deletes the one-time nt.booking.banner.<code> sessionStorage flag on mount', async () => {
    window.sessionStorage.setItem(
      'nt.booking.banner.APT-20261211-0007',
      JSON.stringify({ appointmentCode: 'APT-20261211-0007' })
    );
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    const { unmount } = renderExperience();

    expect(await screen.findByText('Đặt lịch thành công')).toBeInTheDocument();
    expect(window.sessionStorage.getItem('nt.booking.banner.APT-20261211-0007')).toBeNull();

    unmount();
    renderExperience();

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.queryByText('Đặt lịch thành công')).not.toBeInTheDocument();
  });

  it('degrades safely in presentation="widget" when browser storage throws SecurityError and omits web lookup link', async () => {
    const securityError = new DOMException('Blocked in third-party iframe', 'SecurityError');
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw securityError;
    });
    jest.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw securityError;
    });
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    renderExperience({ presentation: 'widget', showCreatedBanner: true });

    expect(await screen.findByText('Đặt lịch thành công')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(document.querySelector('main[data-presentation="widget"]')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tra cứu lịch hẹn khác' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Xem tài khoản' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Về trang dịch vụ' })).not.toBeInTheDocument();

    jest.restoreAllMocks();
  });

  it('links to lookup, account, and tenant home in web mode', async () => {
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    renderExperience({ presentation: 'web' });

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tra cứu lịch hẹn khác' })).toHaveAttribute(
      'href',
      '/pk-alpha/appointments/lookup'
    );
    expect(screen.getByRole('link', { name: 'Xem tài khoản' })).toHaveAttribute(
      'href',
      '/pk-alpha/account'
    );
    expect(screen.getByRole('link', { name: 'Về trang dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
  });

  it('saves a verified Appointment to nt.ledger.v1 when the Customer session is authenticated', async () => {
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: {
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-1',
        verifiedEmail: 'guest@example.vn',
        claimedPhone: '0912345678',
        source: 'otp',
        issuedAt: '2026-12-01T10:00:00.000Z',
        expiresAt: '2099-01-15T10:00:00.000Z',
      },
    });
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    renderExperience();

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    await waitFor(() => {
      const entries = readLedgerEntries('scope-1');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        appointmentCode: 'APT-20261211-0007',
        tenantCode: 'pk-alpha',
        serviceName: 'Khám tổng quát',
        workDate: '2026-01-12',
        slotStart: '08:15',
        slotEnd: '08:45',
        bookedFor: 'self',
      });
    });
  });

  it('does not write to nt.ledger.v1 when the Customer session is unauthenticated', async () => {
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    renderExperience();

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockInspectSession).toHaveBeenCalledWith('pk-alpha');
    });
    expect(window.localStorage.getItem(CUSTOMER_LEDGER_STORAGE_KEY)).toBeNull();
  });

  it('updates nt.ledger.v1 on reschedule while preserving createdAt and bookedFor', async () => {
    const user = userEvent.setup();
    const originalCreatedAt = new Date(Date.now() - 3_600_000).toISOString();
    recordLedgerEntry('scope-1', {
      appointmentCode: 'APT-20261211-0007',
      tenantCode: 'pk-alpha',
      serviceName: 'Khám tổng quát',
      workDate: '2026-01-12',
      slotStart: '08:15',
      slotEnd: '08:45',
      createdAt: originalCreatedAt,
      bookedFor: 'other',
    });
    mockInspectSession.mockResolvedValue({
      status: 'authenticated',
      tenantCode: 'pk-alpha',
      session: {
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-1',
        verifiedEmail: 'guest@example.vn',
        source: 'otp',
        issuedAt: '2026-12-01T10:00:00.000Z',
        expiresAt: '2099-01-15T10:00:00.000Z',
      },
    });
    mockFetchConfirmation.mockResolvedValue(confirmationData);

    renderExperience();

    await user.click(await screen.findByRole('button', { name: 'Đổi lịch hẹn' }));
    await user.click(screen.getByRole('button', { name: 'Confirm reschedule stub' }));

    expect(await screen.findByText('Đổi lịch hẹn thành công.')).toBeInTheDocument();
    await waitFor(() => {
      const entries = readLedgerEntries('scope-1');
      expect(entries).toHaveLength(1);
      expect(entries[0]).toEqual({
        appointmentCode: 'APT-20261211-0007',
        tenantCode: 'pk-alpha',
        serviceName: 'Khám tổng quát',
        workDate: '2026-01-20',
        slotStart: '14:00',
        slotEnd: '14:30',
        createdAt: originalCreatedAt,
        bookedFor: 'other',
      });
    });
  });

  it('renders widget-mode footer actions that invoke callbacks when provided and remain visible after cancellation', async () => {
    const user = userEvent.setup();
    const onBookAnother = jest.fn();
    const onViewServices = jest.fn();
    mockFetchConfirmation.mockResolvedValueOnce(confirmationData);
    mockCancel.mockResolvedValueOnce({
      ...confirmationData.appointment,
      status: 'CANCELLED',
      canModify: false,
    });

    renderExperience({
      presentation: 'widget',
      showCreatedBanner: true,
      onBookAnother,
      onViewServices,
    });

    const bookAnotherBtn = await screen.findByRole('button', { name: 'Đặt lịch hẹn khác' });
    const viewServicesBtn = screen.getByRole('button', { name: 'Xem danh sách dịch vụ' });
    expect(bookAnotherBtn).toBeInTheDocument();
    expect(viewServicesBtn).toBeInTheDocument();

    await user.click(bookAnotherBtn);
    await user.click(viewServicesBtn);
    expect(onBookAnother).toHaveBeenCalledTimes(1);
    expect(onViewServices).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Hủy lịch hẹn' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy lịch' }));

    expect(await screen.findByText('Đã hủy lịch hẹn thành công.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đặt lịch hẹn khác' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xem danh sách dịch vụ' })).toBeInTheDocument();
  });

  it('links widget-mode footer actions and notFound recovery back to /<tenantSlug>/widget on direct visits', async () => {
    mockFetchConfirmation.mockResolvedValueOnce(confirmationData);

    const { unmount } = renderExperience({
      presentation: 'widget',
      showCreatedBanner: true,
    });

    expect(await screen.findByRole('link', { name: 'Đặt lịch hẹn khác' })).toHaveAttribute(
      'href',
      '/pk-alpha/widget'
    );
    expect(screen.getByRole('link', { name: 'Xem danh sách dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha/widget'
    );

    unmount();

    mockFetchConfirmation.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 404,
        errorCode: 'SYS_001',
        message: 'Không tìm thấy lịch hẹn phù hợp.',
      })
    );

    renderExperience({ presentation: 'widget' });

    expect(await screen.findByText('Không tìm thấy lịch hẹn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem danh sách dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha/widget'
    );
  });

  it('invokes recovery callback in widget-mode notFound state when provided', async () => {
    const user = userEvent.setup();
    const onViewServices = jest.fn();
    mockFetchConfirmation.mockRejectedValueOnce(
      new AppointmentApiError({
        status: 404,
        errorCode: 'SYS_001',
        message: 'Không tìm thấy lịch hẹn phù hợp.',
      })
    );

    renderExperience({
      presentation: 'widget',
      onViewServices,
    });

    const recoveryBtn = await screen.findByRole('button', { name: 'Xem danh sách dịch vụ' });
    await user.click(recoveryBtn);
    expect(onViewServices).toHaveBeenCalledTimes(1);
  });

  it('hides stale confirmation data during an in-flight refetch and shows verification when refetch returns 401 requiresVerification', async () => {
    let rejectRefetch: ((error: Error) => void) | null = null;
    mockFetchConfirmation.mockResolvedValueOnce(confirmationData).mockImplementationOnce(
      () =>
        new Promise<AppointmentConfirmationData>((resolve, reject) => {
          void resolve;
          rejectRefetch = reject;
        })
    );

    const { queryClient } = renderExperience();

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();

    act(() => {
      void queryClient.refetchQueries({
        queryKey: ['appointments', 'confirmation', 'pk-alpha', 'APT-20261211-0007'],
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Đang tải thông tin lịch hẹn...');
    });
    expect(screen.queryByText('Khám tổng quát')).not.toBeInTheDocument();

    act(() => {
      rejectRefetch?.(
        new AppointmentApiError({
          status: 401,
          errorCode: 'SYS_001',
          message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
          requiresVerification: true,
        })
      );
    });

    expect(await screen.findByTestId('email-otp-stub')).toBeInTheDocument();
    expect(screen.getByText('Xác minh để xem chi tiết lịch hẹn.')).toBeInTheDocument();
    expect(screen.queryByText('Khám tổng quát')).not.toBeInTheDocument();
  });

  it('immediately garbage-collects the cached confirmation entry when unmounted', async () => {
    mockFetchConfirmation.mockResolvedValueOnce(confirmationData);

    const { unmount, queryClient } = renderExperience();
    const queryKey = ['appointments', 'confirmation', 'pk-alpha', 'APT-20261211-0007'];

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(queryClient.getQueryData(queryKey)).toBeDefined();

    unmount();

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKey)).toBeUndefined();
    });
  });
});
