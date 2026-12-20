import { fetchCounterServices, fetchCounterSnapshot, CounterApiError } from './counter-api';

const snapshotPayload = {
  id: 't-1',
  ticketCode: 'A-001',
  status: 'WAITING',
};

const service = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('counter client API', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches and validates the shared snapshot with and without serviceId', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            board: {
              workDate: '2026-12-20',
              serviceId: 'svc-1',
              waitingTickets: [snapshotPayload],
              callingTickets: [],
              servingTickets: [],
              completedTickets: [],
              specialists: [],
            },
            appointments: [],
            tickets: [],
            serverTimeUtc: '2026-12-20T10:00:00.000Z',
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            board: {
              workDate: '2026-12-20',
              serviceId: null,
              waitingTickets: [],
              callingTickets: [],
              servingTickets: [],
              completedTickets: [],
              specialists: [],
            },
            appointments: [],
            tickets: [],
            serverTimeUtc: null,
          },
        })
      );

    const scoped = await fetchCounterSnapshot('svc 1');
    expect(scoped.board.waitingTickets[0]?.ticketCode).toBe('A-001');
    expect(scoped.serverTimeUtc).toBe('2026-12-20T10:00:00.000Z');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      '/api/counter/snapshot?serviceId=svc%201',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
    );

    const unscoped = await fetchCounterSnapshot(null);
    expect(unscoped.serverTimeUtc).toBeNull();
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/counter/snapshot',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('fetches and validates cached services metadata', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: [service],
      })
    );

    await expect(fetchCounterServices()).resolves.toEqual([
      {
        ...service,
        standardDuration: 15,
        price: 150000,
        createdAt: null,
        updatedAt: null,
      },
    ]);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/services',
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' })
    );
  });

  it('throws CounterApiError with BFF error fields on non-OK responses', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'SYS_002',
          message: 'Dữ liệu gửi lên không hợp lệ.',
          data: { serviceId: 'Vui lòng chọn dịch vụ.' },
        },
        400
      )
    );

    await expect(fetchCounterSnapshot('svc-1')).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 400,
      errorCode: 'SYS_002',
      message: 'Dữ liệu gửi lên không hợp lệ.',
      fieldErrors: { serviceId: 'Vui lòng chọn dịch vụ.' },
    });
  });

  it('falls back to a Vietnamese message when an error response has no JSON or message', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 502 }));

    await expect(fetchCounterServices()).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 502,
      message: 'Không thể tải danh mục dịch vụ. Vui lòng thử lại.',
    });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ success: false }, 503));
    await expect(fetchCounterSnapshot('svc-1')).rejects.toMatchObject({
      status: 503,
      message: 'Không thể tải bảng điều phối. Vui lòng thử lại.',
    });
  });

  it('maps network failures to a Vietnamese message and rethrows aborts', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(fetchCounterSnapshot('svc-1')).rejects.toThrow(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );

    const abortError = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortError);
    await expect(fetchCounterSnapshot('svc-1')).rejects.toBe(abortError);
  });

  it('rejects malformed successful response payloads with plain Vietnamese errors', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { board: {} } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: [{ id: 'svc-1' }] }));

    await expect(fetchCounterSnapshot('svc-1')).rejects.toThrow(
      'Dữ liệu bảng điều phối trả về không hợp lệ. Vui lòng thử lại.'
    );
    await expect(fetchCounterServices()).rejects.toThrow(
      'Dữ liệu danh mục dịch vụ trả về không hợp lệ. Vui lòng thử lại.'
    );
  });

  it('exposes CounterApiError status and code for caller handling', () => {
    const error = new CounterApiError('Phiếu đã thay đổi.', 409, {
      errorCode: 'QUEUE_012',
      fieldErrors: { expectedVersion: 'Lỗi phiên bản' },
    });

    expect(error.status).toBe(409);
    expect(error.errorCode).toBe('QUEUE_012');
    expect(error.fieldErrors).toEqual({ expectedVersion: 'Lỗi phiên bản' });
  });
});
