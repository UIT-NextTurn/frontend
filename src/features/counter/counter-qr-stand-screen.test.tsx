import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { CounterApiError } from './counter-api';
import { fetchCounterReceptionPoints, fetchCounterReceptionQr } from './counter-intake-api';
import type { CounterReceptionPoint, CounterReceptionQr } from './counter-intake.schema';
import { CounterQrStandScreen, type CounterQrStandScreenProps } from './counter-qr-stand-screen';
import {
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    refresh: jest.fn(),
  }),
}));

jest.mock('./counter-intake-api', () => ({
  fetchCounterReceptionPoints: jest.fn(),
  fetchCounterReceptionQr: jest.fn(),
}));

jest.mock('qrcode.react', () => {
  const React = jest.requireActual('react') as typeof import('react');
  return {
    QRCodeSVG: (props: { value?: string; 'aria-label'?: string }) =>
      React.createElement('svg', {
        'data-testid': 'qr-code-svg',
        'data-value': props.value,
        role: 'img',
        'aria-label': props['aria-label'],
      }),
  };
});

const mockedFetchPoints = fetchCounterReceptionPoints as jest.MockedFunction<
  typeof fetchCounterReceptionPoints
>;
const mockedFetchQr = fetchCounterReceptionQr as jest.MockedFunction<
  typeof fetchCounterReceptionQr
>;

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

function makeQr(overrides: Partial<CounterReceptionQr> = {}): CounterReceptionQr {
  return {
    receptionPointId: 'rp-1',
    pointCode: 'LOBBY-01',
    pointName: 'Sảnh chính',
    locationLabel: 'Tầng 1',
    tenantCode: 'pk-alpha',
    serviceId: null,
    serviceCode: null,
    serviceName: null,
    qrMode: 'DYNAMIC',
    qrToken: 'token-1',
    checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-1',
    rotationSeconds: 60,
    issuedAt: '2026-12-20T09:00:00',
    expiresAt: '2026-12-20T09:01:00',
    remainingSeconds: 42,
    ...overrides,
  };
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

function renderStand(
  props: Partial<CounterQrStandScreenProps> = {},
  options: { searchParams?: string; onUrlUpdate?: (event: { queryString: string }) => void } = {}
) {
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <NuqsTestingAdapter
        searchParams={options.searchParams ?? ''}
        onUrlUpdate={options.onUrlUpdate}
        hasMemory
      >
        <CounterQrStandScreen
          tenantCode="pk-alpha"
          userId="cs-1"
          tenantName="Phòng khám Alpha"
          {...props}
        />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

async function flushPromises(): Promise<void> {
  for (let index = 0; index < 3; index += 1) {
    await act(async () => {
      await Promise.resolve();
      await jest.advanceTimersByTimeAsync(0);
    });
  }
}

async function advanceTimers(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
  await flushPromises();
}

describe('CounterQrStandScreen', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T09:00:00Z'));
    notifyManager.setScheduler((callback) => {
      callback();
    });
    window.localStorage.clear();
    mockPush.mockReset();
    mockedFetchPoints.mockReset();
    mockedFetchQr.mockReset();
  });

  afterEach(() => {
    notifyManager.setScheduler((callback) => {
      setTimeout(callback, 0);
    });
    jest.useRealTimers();
  });

  it('renders the display-only tablet view with tenant, Reception Point, Service, and QR payload', async () => {
    mockedFetchPoints.mockResolvedValue([
      makePoint({ serviceId: 'svc-1', serviceCode: 'SVC-0001', serviceName: 'Khám tổng quát' }),
    ]);
    mockedFetchQr.mockResolvedValue(
      makeQr({
        serviceId: 'svc-1',
        serviceCode: 'SVC-0001',
        serviceName: 'Khám tổng quát',
        remainingSeconds: 42,
      })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(mockedFetchQr).toHaveBeenCalledWith('rp-1', expect.any(AbortSignal));
    expect(screen.getByText('Phòng khám Alpha')).toBeInTheDocument();
    expect(screen.getAllByText('Sảnh chính').length).toBeGreaterThan(0);
    expect(screen.getByText('Tầng 1')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-1'
    );
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('42');
    expect(
      screen.queryByRole('button', { name: /Lấy số|Check-in|Gọi số|Hoàn thành|Vắng mặt/i })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Tiếp nhận|Gọi số|Check-in/i })
    ).not.toBeInTheDocument();
  });

  it('omits the optional Service and location labels when the Reception Point has none', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ locationLabel: null })]);
    mockedFetchQr.mockResolvedValue(makeQr({ locationLabel: null }));

    renderStand({ tenantName: undefined }, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.queryByText(/Dịch vụ:/)).not.toBeInTheDocument();
    expect(screen.queryByText('Tầng 1')).not.toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
  });

  it('restores a remembered ACTIVE Reception Point, syncs ?pointId=, and persists manual selection', async () => {
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-2');
    const onUrlUpdate = jest.fn();
    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-1' }),
      makePoint({ id: 'rp-2', pointName: 'Quầy 2', locationLabel: 'Tầng 2' }),
    ]);
    mockedFetchQr.mockImplementation(async (pointId) =>
      makeQr({
        receptionPointId: pointId,
        pointName: pointId === 'rp-2' ? 'Quầy 2' : 'Sảnh chính',
        checkInUrl: `https://app.nextturn.vn/pk-alpha/check-in?token=${pointId}`,
      })
    );

    renderStand({}, { onUrlUpdate });
    await flushPromises();
    await advanceTimers(100);

    expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('rp-2');
    expect(mockedFetchQr).toHaveBeenCalledWith('rp-2', expect.any(AbortSignal));
    expect(JSON.stringify(onUrlUpdate.mock.calls)).toContain('rp-2');

    fireEvent.change(screen.getByLabelText('Điểm tiếp đón'), { target: { value: 'rp-1' } });
    await flushPromises();

    expect(readRememberedReceptionPointId('pk-alpha', 'cs-1')).toBe('rp-1');
    expect(mockedFetchQr).toHaveBeenLastCalledWith('rp-1', expect.any(AbortSignal));
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=rp-1'
    );

    fireEvent.change(screen.getByLabelText('Điểm tiếp đón'), { target: { value: '' } });
    await flushPromises();
    expect(readRememberedReceptionPointId('pk-alpha', 'cs-1')).toBeNull();
    expect(screen.getByTestId('qr-point-required')).toBeInTheDocument();
  });

  it('falls back to the remembered selection when the URL pointId is unknown, and clears a stale id alone', async () => {
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-2');
    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-1' }),
      makePoint({ id: 'rp-2', pointName: 'Quầy 2' }),
    ]);
    mockedFetchQr.mockResolvedValue(makeQr({ receptionPointId: 'rp-2', pointName: 'Quầy 2' }));

    const first = renderStand({}, { searchParams: 'pointId=rp-missing' });
    await flushPromises();
    expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('rp-2');
    expect(mockedFetchQr).toHaveBeenCalledWith('rp-2', expect.any(AbortSignal));
    first.unmount();

    window.localStorage.clear();
    mockedFetchQr.mockClear();
    const onUrlUpdate = jest.fn();
    renderStand({}, { searchParams: 'pointId=rp-missing', onUrlUpdate });
    await flushPromises();
    await advanceTimers(100);
    expect(screen.getByLabelText('Điểm tiếp đón')).toHaveValue('');
    expect(screen.getByTestId('qr-point-required')).toBeInTheDocument();
    expect(mockedFetchQr).not.toHaveBeenCalled();
    expect(onUrlUpdate).toHaveBeenCalled();
  });

  it('never calls the QR endpoint for an INACTIVE Reception Point and renders the Vietnamese placeholder', async () => {
    mockedFetchPoints.mockResolvedValue([
      makePoint({
        id: 'rp-inactive',
        status: 'INACTIVE',
        pointName: 'Quầy tạm ngưng',
        locationLabel: null,
      }),
    ]);
    mockedFetchQr.mockResolvedValue(makeQr());

    renderStand({}, { searchParams: 'pointId=rp-inactive' });
    await flushPromises();

    expect(screen.getByTestId('qr-inactive-placeholder')).toHaveTextContent(
      'Điểm tiếp đón đang tạm ngưng'
    );
    expect(screen.getByTestId('qr-inactive-placeholder')).toHaveTextContent('mở lại');
    expect(screen.getByRole('option', { name: 'Quầy tạm ngưng (Tạm ngưng)' })).toBeInTheDocument();
    await advanceTimers(180_000);
    expect(mockedFetchQr).not.toHaveBeenCalled();
  });

  it('renders the inactive placeholder when a remembered Reception Point later becomes INACTIVE', async () => {
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-inactive');
    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-active' }),
      makePoint({ id: 'rp-inactive', status: 'INACTIVE' }),
    ]);
    mockedFetchQr.mockResolvedValue(makeQr());

    renderStand();
    await flushPromises();

    expect(screen.getByTestId('qr-inactive-placeholder')).toBeInTheDocument();
    expect(mockedFetchQr).not.toHaveBeenCalled();
  });

  it('rotates a DYNAMIC QR before expiry and updates the countdown ring', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-1',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-1',
          remainingSeconds: 5,
          rotationSeconds: 60,
        })
      )
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-2',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-2',
          remainingSeconds: 60,
          rotationSeconds: 60,
        })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('5');

    await advanceTimers(2_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('3');

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-2'
    );
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('60');
  });

  it('drives the DYNAMIC countdown from expiresAt as a UTC fallback', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr.mockResolvedValue(
      makeQr({
        remainingSeconds: null,
        expiresAt: '2026-12-20T09:00:30',
        rotationSeconds: 60,
      })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('30');
    await advanceTimers(1_000);
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('29');
  });

  it('anchors the countdown to the expiresAt timestamp at fetch completion', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    let resolveQr: (value: CounterReceptionQr) => void = () => {};
    mockedFetchQr.mockImplementation(
      () =>
        new Promise<CounterReceptionQr>((resolve) => {
          resolveQr = resolve;
        })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    jest.setSystemTime(new Date('2026-12-20T09:00:10Z'));
    await act(async () => {
      resolveQr(
        makeQr({
          remainingSeconds: null,
          expiresAt: '2026-12-20T09:00:30',
          rotationSeconds: 60,
        })
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('20');
    await advanceTimers(1_000);
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('19');
  });

  it('visually flags an expired DYNAMIC QR during a failed refresh without blanking it', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 3 }))
      .mockRejectedValue(new Error('network'));

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    expect(screen.getByTestId('qr-code-frame')).toHaveAttribute('data-expired', 'false');

    await advanceTimers(3_000);

    expect(screen.getByTestId('qr-error-notice')).toHaveTextContent(
      'Không thể làm mới mã QR. Nền tảng đang tự thử lại.'
    );
    expect(screen.getByTestId('qr-code-frame')).toHaveAttribute('data-expired', 'true');
    expect(screen.getByTestId('qr-expired-notice')).toHaveTextContent(
      'Mã QR đã hết hạn. Vui lòng chờ mã mới.'
    );
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
    expect(screen.getByTestId('qr-countdown')).toHaveTextContent('0');
  });

  it('keeps the last DYNAMIC QR visible, shows a sanitized retry notice, and retries after backoff', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 5 }))
      .mockRejectedValueOnce(new Error('SYS_001 backend failure TICKET_009'))
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-2',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-2',
          remainingSeconds: 40,
        })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    await advanceTimers(3_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);
    const notice = screen.getByTestId('qr-error-notice');
    expect(notice).toHaveTextContent('Không thể làm mới mã QR. Nền tảng đang tự thử lại.');
    expect(notice).not.toHaveTextContent('SYS_001');
    expect(notice).not.toHaveTextContent('TICKET_009');
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-1'
    );

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-2'
    );
  });

  it('backs off progressively across repeated DYNAMIC failures', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 3 }))
      .mockRejectedValueOnce(new Error('network-1'))
      .mockRejectedValueOnce(new Error('network-2'))
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-2',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-2',
          remainingSeconds: 50,
        })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-error-notice')).toBeInTheDocument();

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('qr-error-notice')).toBeInTheDocument();

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(4);
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();
  });

  it('stops polling and reloads Reception Points when QR fetch returns CHECKIN_003', async () => {
    mockedFetchPoints
      .mockResolvedValueOnce([makePoint()])
      .mockResolvedValueOnce([makePoint({ status: 'INACTIVE' })]);
    mockedFetchQr.mockRejectedValueOnce(
      new CounterApiError('Điểm tiếp đón đang tạm ngưng.', 409, { errorCode: 'CHECKIN_003' })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(mockedFetchPoints).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-inactive-placeholder')).toHaveTextContent(
      'Điểm tiếp đón đang tạm ngưng'
    );
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();

    await advanceTimers(30_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);
  });

  it('recovers without aborting the fresh QR fetch when reloading after a CHECKIN_003 refresh failure', async () => {
    mockedFetchPoints
      .mockResolvedValueOnce([makePoint()])
      .mockResolvedValueOnce([makePoint({ status: 'INACTIVE' })])
      .mockResolvedValueOnce([makePoint({ status: 'ACTIVE' })]);

    const recoveredFetch: {
      resolve: ((value: CounterReceptionQr) => void) | null;
      signal?: AbortSignal;
    } = { resolve: null };

    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 5 }))
      .mockRejectedValueOnce(
        new CounterApiError('Điểm tiếp đón đang tạm ngưng.', 409, { errorCode: 'CHECKIN_003' })
      )
      .mockImplementationOnce(
        (pointId, signal) =>
          new Promise<CounterReceptionQr>((resolve) => {
            expect(pointId).toBe('rp-1');
            recoveredFetch.signal = signal;
            recoveredFetch.resolve = resolve;
          })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-1'
    );

    await advanceTimers(3_000);
    expect(mockedFetchPoints).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-inactive-placeholder')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tải lại Điểm tiếp đón' }));
    await flushPromises();

    expect(mockedFetchPoints).toHaveBeenCalledTimes(3);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
    expect(recoveredFetch.signal?.aborted).toBe(false);
    expect(screen.getByTestId('qr-loading')).toBeInTheDocument();

    recoveredFetch.resolve?.(
      makeQr({
        qrToken: 'token-recovered',
        checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-recovered',
        remainingSeconds: 45,
      })
    );
    await flushPromises();

    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-recovered'
    );
    expect(screen.queryByTestId('qr-inactive-placeholder')).not.toBeInTheDocument();
    expect(mockedFetchPoints).toHaveBeenCalledTimes(3);
  });

  it('shows the retry notice when the initial DYNAMIC fetch fails, then recovers on automatic retry', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockRejectedValueOnce(new Error('SYS_001'))
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 45 }));

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.queryByTestId('qr-code-svg')).not.toBeInTheDocument();
    expect(screen.getByTestId('qr-error-notice')).not.toHaveTextContent('SYS_001');
    expect(screen.getByText('Sảnh chính')).toBeInTheDocument();

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();
  });

  it('retries immediately on manual retry and cancels the pending backoff timer', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 5 }))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-2',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-2',
          remainingSeconds: 40,
        })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    await advanceTimers(3_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    await flushPromises();
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();

    await advanceTimers(2_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
  });

  it('resets the DYNAMIC failure backoff after a manual retry', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 5 }))
      .mockRejectedValueOnce(new Error('failure-1'))
      .mockRejectedValueOnce(new Error('failure-2'))
      .mockRejectedValueOnce(new Error('failure-3'))
      .mockResolvedValueOnce(
        makeQr({
          qrToken: 'token-5',
          checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-5',
          remainingSeconds: 40,
        })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    await advanceTimers(3_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    await flushPromises();
    expect(mockedFetchQr).toHaveBeenCalledTimes(4);

    await advanceTimers(1_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(5);
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-5'
    );
  });

  it('renders a STATIC QR cleanly without a countdown ring or periodic refresh timer', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ qrMode: 'STATIC' })]);
    mockedFetchQr.mockResolvedValue(
      makeQr({
        qrMode: 'STATIC',
        rotationSeconds: null,
        remainingSeconds: 42,
        checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=static-token',
      })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=static-token'
    );
    expect(screen.queryByTestId('qr-countdown')).not.toBeInTheDocument();
    expect(screen.queryByText(/Làm mới sau/)).not.toBeInTheDocument();

    await advanceTimers(180_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);
  });

  it('honors the QR payload STATIC mode over the selected point DYNAMIC mode', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ qrMode: 'DYNAMIC' })]);
    mockedFetchQr.mockResolvedValue(makeQr({ qrMode: 'STATIC', remainingSeconds: 42 }));

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.queryByTestId('qr-countdown')).not.toBeInTheDocument();
    await advanceTimers(120_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);
  });

  it('shows a plain retry notice for a failed STATIC fetch and retries only on demand', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ qrMode: 'STATIC' })]);
    mockedFetchQr
      .mockRejectedValueOnce(new Error('SYS_001'))
      .mockResolvedValueOnce(makeQr({ qrMode: 'STATIC', remainingSeconds: 0 }));

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    expect(screen.getByTestId('qr-error-notice')).toHaveTextContent(
      'Không thể tải mã QR. Vui lòng thử lại.'
    );
    await advanceTimers(60_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại ngay' }));
    await flushPromises();
    expect(mockedFetchQr).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
  });

  it('reports Reception Point loading errors and reloads the list on demand', async () => {
    mockedFetchPoints
      .mockRejectedValueOnce(new Error('SYS_001'))
      .mockResolvedValueOnce([makePoint()]);
    mockedFetchQr.mockResolvedValue(makeQr());

    renderStand();
    await flushPromises();

    expect(screen.getByTestId('qr-points-error')).toHaveTextContent(
      'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.'
    );
    expect(screen.queryByTestId('qr-points-error')).not.toHaveTextContent('SYS_001');
    expect(mockedFetchQr).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Tải lại Điểm tiếp đón' }));
    await flushPromises();

    expect(screen.queryByTestId('qr-points-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('qr-point-required')).toHaveTextContent(
      'Chọn Điểm tiếp đón đang hoạt động'
    );
    expect(screen.getByLabelText('Điểm tiếp đón')).toBeEnabled();

    fireEvent.change(screen.getByLabelText('Điểm tiếp đón'), { target: { value: 'rp-1' } });
    await flushPromises();
    expect(mockedFetchQr).toHaveBeenCalledWith('rp-1', expect.any(AbortSignal));
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
  });

  it('shows an empty-state notice when no Reception Point is ACTIVE', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ id: 'rp-inactive', status: 'INACTIVE' })]);
    mockedFetchQr.mockResolvedValue(makeQr());

    renderStand();
    await flushPromises();

    expect(screen.getByTestId('qr-empty-points')).toHaveTextContent(
      'Chưa có Điểm tiếp đón đang hoạt động. Vui lòng liên hệ Quản trị viên cơ sở.'
    );
    expect(screen.getByLabelText('Điểm tiếp đón')).toBeDisabled();
    expect(mockedFetchQr).not.toHaveBeenCalled();
  });

  it('shows a loading status while the Reception Point list is pending', () => {
    mockedFetchPoints.mockImplementation(() => new Promise(() => {}));

    renderStand();

    expect(screen.getByTestId('qr-points-loading')).toHaveTextContent(
      'Đang tải danh sách Điểm tiếp đón...'
    );
  });

  it('ignores a resolved QR payload after unmount', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    let resolveQr: (value: CounterReceptionQr) => void = () => {};
    mockedFetchQr.mockImplementation(
      () =>
        new Promise<CounterReceptionQr>((resolve) => {
          resolveQr = resolve;
        })
    );

    const view = renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    view.unmount();
    await act(async () => {
      resolveQr(makeQr());
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('ignores Reception Point list results after unmount', async () => {
    let resolvePoints: (value: CounterReceptionPoint[]) => void = () => {};
    mockedFetchPoints.mockImplementation(
      () =>
        new Promise<CounterReceptionPoint[]>((resolve) => {
          resolvePoints = resolve;
        })
    );
    const resolvedView = renderStand();
    resolvedView.unmount();
    await act(async () => {
      resolvePoints([makePoint()]);
      await Promise.resolve();
      await Promise.resolve();
    });

    let rejectPoints: (reason?: unknown) => void = () => {};
    mockedFetchPoints.mockImplementation(
      () =>
        new Promise<CounterReceptionPoint[]>((resolve, reject) => {
          void resolve;
          rejectPoints = reject;
        })
    );
    const rejectedView = renderStand();
    rejectedView.unmount();
    await act(async () => {
      rejectPoints(new Error('late failure'));
      await Promise.resolve();
      await Promise.resolve();
    });
  });

  it('aborts an in-flight QR fetch when unmounted and ignores the aborted rejection', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    let capturedSignal: AbortSignal | undefined;
    mockedFetchQr.mockImplementation(
      (pointId, signal) =>
        new Promise<CounterReceptionQr>((resolve, reject) => {
          expect(pointId).toBe('rp-1');
          void resolve;
          capturedSignal = signal;
          signal?.addEventListener('abort', () => {
            const error = new Error('Aborted');
            error.name = 'AbortError';
            reject(error);
          });
        })
    );

    const view = renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    expect(capturedSignal?.aborted).toBe(false);

    view.unmount();
    expect(capturedSignal?.aborted).toBe(true);
    await flushPromises();
  });

  it('enables the launch button only for an ACTIVE Reception Point and opens the kiosk stand route', async () => {
    const mockRequestFullscreen = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: mockRequestFullscreen,
    });

    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-1', status: 'ACTIVE' }),
      makePoint({ id: 'rp-inactive', status: 'INACTIVE', pointName: 'Quầy tạm ngưng' }),
    ]);
    mockedFetchQr.mockResolvedValue(makeQr());

    const view = renderStand({ tenantSlug: 'pk-alpha' });
    await flushPromises();

    const launchButton = screen.getByTestId('qr-launch-stand-button');
    expect(launchButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Điểm tiếp đón'), { target: { value: 'rp-1' } });
    await flushPromises();
    expect(launchButton).toBeEnabled();

    fireEvent.click(launchButton);
    expect(mockRequestFullscreen).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/pk-alpha/counter/qr/stand?pointId=rp-1');
    view.unmount();

    mockPush.mockReset();
    renderStand({ tenantSlug: 'pk-alpha' }, { searchParams: 'pointId=rp-inactive' });
    await flushPromises();
    expect(screen.getByTestId('qr-launch-stand-button')).toBeDisabled();
  });

  it('still navigates to the kiosk stand route if requestFullscreen rejects', async () => {
    const mockRequestFullscreen = jest.fn().mockRejectedValue(new Error('Fullscreen denied'));
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      writable: true,
      value: mockRequestFullscreen,
    });

    mockedFetchPoints.mockResolvedValue([makePoint({ id: 'rp-1', status: 'ACTIVE' })]);
    mockedFetchQr.mockResolvedValue(makeQr());

    renderStand({ tenantSlug: 'pk-alpha' }, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    fireEvent.click(screen.getByTestId('qr-launch-stand-button'));
    await flushPromises();

    expect(mockPush).toHaveBeenCalledWith('/pk-alpha/counter/qr/stand?pointId=rp-1');
  });

  it('renders only the QR display card and guarded exit in kiosk mode with zero staff controls or links', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ id: 'rp-1' })]);
    mockedFetchQr.mockResolvedValue(makeQr());

    const { container } = renderStand(
      { tenantSlug: 'pk-alpha', presentationMode: 'kiosk', tenantName: 'Phòng khám Alpha' },
      { searchParams: 'pointId=rp-1' }
    );
    await flushPromises();

    expect(screen.getByTestId('counter-qr-kiosk-stand')).toBeInTheDocument();
    expect(screen.getByTestId('qr-stand-display')).toBeInTheDocument();
    expect(screen.getByTestId('qr-code-svg')).toBeInTheDocument();
    expect(screen.getByTestId('qr-countdown')).toBeInTheDocument();
    expect(screen.getByTestId('qr-stand-guarded-exit')).toBeInTheDocument();

    expect(container.querySelector('header')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Điểm tiếp đón')).not.toBeInTheDocument();
    expect(screen.queryByTestId('qr-launch-stand-button')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Tải lại Điểm tiếp đón/i })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Đăng xuất/i })).not.toBeInTheDocument();
    expect(container.querySelectorAll('a')).toHaveLength(0);
    expect(container.textContent).not.toContain('pk-alpha');
  });

  it('does not expose tenantCode in kiosk mode when tenantName is omitted', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint({ id: 'rp-1' })]);
    mockedFetchQr.mockResolvedValue(makeQr());

    const { container } = renderStand(
      { tenantSlug: 'pk-alpha', presentationMode: 'kiosk', tenantName: '' },
      { searchParams: 'pointId=rp-1' }
    );
    await flushPromises();

    expect(screen.getByTestId('qr-stand-display')).toBeInTheDocument();
    expect(container.textContent).not.toContain('pk-alpha');
  });

  it('preserves the active Reception Point via remembered storage fallback in kiosk mode', async () => {
    writeRememberedReceptionPointId('pk-alpha', 'cs-1', 'rp-2');
    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-1' }),
      makePoint({ id: 'rp-2', pointName: 'Quầy 2', locationLabel: 'Tầng 2' }),
    ]);
    mockedFetchQr.mockResolvedValue(makeQr({ receptionPointId: 'rp-2', pointName: 'Quầy 2' }));

    renderStand({ tenantSlug: 'pk-alpha', presentationMode: 'kiosk' });
    await flushPromises();

    expect(mockedFetchQr).toHaveBeenCalledWith('rp-2', expect.any(AbortSignal));
    expect(screen.getByText('Quầy 2')).toBeInTheDocument();
  });

  it('renders the inactive Reception Point placeholder in kiosk mode without staff header', async () => {
    mockedFetchPoints.mockResolvedValue([
      makePoint({ id: 'rp-inactive', status: 'INACTIVE', pointName: 'Quầy tạm ngưng' }),
    ]);

    const { container } = renderStand(
      { tenantSlug: 'pk-alpha', presentationMode: 'kiosk' },
      { searchParams: 'pointId=rp-inactive' }
    );
    await flushPromises();

    expect(screen.getByTestId('qr-inactive-placeholder')).toHaveTextContent(
      'Điểm tiếp đón đang tạm ngưng'
    );
    expect(container.querySelector('header')).not.toBeInTheDocument();
    expect(mockedFetchQr).not.toHaveBeenCalled();
  });

  it('opens ConfirmDialog on single click, stays on kiosk on Escape/Cancel, exits fullscreen on Confirm, and announces status politely', async () => {
    const mockExitFullscreen = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      configurable: true,
      writable: true,
      value: mockExitFullscreen,
    });

    mockedFetchPoints.mockResolvedValue([makePoint({ id: 'rp-1' })]);
    mockedFetchQr.mockResolvedValue(makeQr());

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <LiveAnnouncerProvider politeQueueDelayMs={0}>
          <NuqsTestingAdapter searchParams="pointId=rp-1" hasMemory>
            <CounterQrStandScreen
              tenantCode="pk-alpha"
              tenantSlug="pk-alpha"
              userId="cs-1"
              tenantName="Phòng khám Alpha"
              presentationMode="kiosk"
            />
          </NuqsTestingAdapter>
        </LiveAnnouncerProvider>
      </QueryClientProvider>
    );
    await flushPromises();

    const exitButton = screen.getByRole('button', { name: 'Thoát màn hình hiển thị' });
    expect(exitButton).toBe(screen.getByTestId('qr-stand-guarded-exit'));
    expect(exitButton).toHaveTextContent('Thoát màn hình hiển thị');
    expect(exitButton).not.toHaveAttribute('aria-label');
    expect(exitButton).toHaveClass('border-nt-rule-strong');
    expect(exitButton).not.toHaveClass('border-nt-rule');

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveAttribute('role', 'status');

    // Pressing Escape while the dialog is closed must ignore navigation and keep the dialog closed.
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.keyDown(exitButton, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();

    // Single click opens ConfirmDialog without exiting immediately.
    exitButton.focus();
    fireEvent.click(exitButton);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();

    // Pressing Escape inside ConfirmDialog closes it, stays on kiosk, restores focus, and announces cancellation.
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await advanceTimers(0);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
    expect(exitButton).toHaveFocus();
    expect(politeRegion).toHaveTextContent('Đã hủy thoát. Tiếp tục ở màn hình hiển thị QR.');

    // Clicking Cancel inside ConfirmDialog closes it, stays on kiosk, restores focus, and announces cancellation.
    fireEvent.click(exitButton);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    await advanceTimers(0);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
    expect(exitButton).toHaveFocus();
    expect(politeRegion).toHaveTextContent('Đã hủy thoát. Tiếp tục ở màn hình hiển thị QR.');

    // Confirming exits fullscreen, announces exit status, and returns to staff setup with ?pointId=.
    fireEvent.click(exitButton);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận thoát' }));
    await advanceTimers(0);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockExitFullscreen).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/pk-alpha/counter/qr?pointId=rp-1');
    expect(politeRegion).toHaveTextContent(
      'Đang thoát màn hình hiển thị QR về màn hình thiết lập.'
    );

    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: null,
    });
  });

  it('renders a session-expired recovery card linking to /login when point loading returns HTTP 401', async () => {
    mockedFetchPoints.mockRejectedValueOnce(
      new CounterApiError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401, {
        errorCode: 'SYS_008',
      })
    );

    renderStand();
    await flushPromises();

    const expiredCard = screen.getByTestId('counter-session-expired-card');
    expect(expiredCard).toBeInTheDocument();
    expect(screen.queryByTestId('qr-points-error')).not.toBeInTheDocument();
    expect(expiredCard.textContent).not.toContain('SYS_008');
    expect(expiredCard.textContent).not.toContain('AUTH_005');
    expect(screen.getByRole('link', { name: /Đăng nhập lại/i })).toHaveAttribute(
      'href',
      '/login?reason=expired&tenantCode=pk-alpha'
    );
  });

  it('halts exponential backoff and countdown ring on HTTP 401 during QR fetch and shows the recovery card', async () => {
    mockedFetchPoints.mockResolvedValue([makePoint()]);
    mockedFetchQr.mockRejectedValueOnce(
      new CounterApiError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401, {
        errorCode: 'SYS_008',
      })
    );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();

    const expiredCard = screen.getByTestId('counter-session-expired-card');
    expect(expiredCard).toBeInTheDocument();
    expect(screen.queryByTestId('qr-error-notice')).not.toBeInTheDocument();
    expect(screen.queryByTestId('qr-countdown')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Đăng nhập lại/i })).toHaveAttribute(
      'href',
      '/login?reason=expired&tenantCode=pk-alpha'
    );
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);

    await advanceTimers(30_000);
    expect(mockedFetchQr).toHaveBeenCalledTimes(1);
  });

  it('recovers without aborting the fresh QR fetch when retrying after an HTTP 401 refresh failure', async () => {
    mockedFetchPoints
      .mockResolvedValueOnce([makePoint()])
      .mockResolvedValueOnce([makePoint({ status: 'ACTIVE' })]);

    const recoveredFetch: {
      resolve: ((value: CounterReceptionQr) => void) | null;
      signal?: AbortSignal;
    } = { resolve: null };

    mockedFetchQr
      .mockResolvedValueOnce(makeQr({ remainingSeconds: 5 }))
      .mockRejectedValueOnce(
        new CounterApiError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.', 401, {
          errorCode: 'SYS_008',
        })
      )
      .mockImplementationOnce(
        (pointId, signal) =>
          new Promise<CounterReceptionQr>((resolve) => {
            expect(pointId).toBe('rp-1');
            recoveredFetch.signal = signal;
            recoveredFetch.resolve = resolve;
          })
      );

    renderStand({}, { searchParams: 'pointId=rp-1' });
    await flushPromises();
    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-1'
    );

    await advanceTimers(3_000);
    expect(screen.getByTestId('counter-session-expired-card')).toBeInTheDocument();
    expect(mockedFetchPoints).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await flushPromises();

    expect(mockedFetchPoints).toHaveBeenCalledTimes(2);
    expect(mockedFetchQr).toHaveBeenCalledTimes(3);
    expect(recoveredFetch.signal?.aborted).toBe(false);
    expect(screen.getByTestId('qr-loading')).toBeInTheDocument();

    recoveredFetch.resolve?.(
      makeQr({
        qrToken: 'token-recovered-401',
        checkInUrl: 'https://app.nextturn.vn/pk-alpha/check-in?token=token-recovered-401',
        remainingSeconds: 45,
      })
    );
    await flushPromises();

    expect(screen.getByTestId('qr-code-svg')).toHaveAttribute(
      'data-value',
      'https://app.nextturn.vn/pk-alpha/check-in?token=token-recovered-401'
    );
    expect(screen.queryByTestId('counter-session-expired-card')).not.toBeInTheDocument();
    expect(mockedFetchPoints).toHaveBeenCalledTimes(2);
  });
});
