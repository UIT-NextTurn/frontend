import {
  callNextTicket,
  completeTicket,
  CounterApiError,
  fetchCounterServices,
  fetchCounterSnapshot,
  immediateIntakeTicket,
  markTicketNoShow,
  reassignTicketServicePoint,
  recallTicket,
  serveTicket,
} from './counter-api';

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
              servicePoints: [],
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
              servicePoints: [],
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

  it('calls call-next with the OpenAPI body and validates the returned ticket', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          id: 't-1',
          ticketCode: 'A-001',
          status: 'CALLING',
          counterStaffId: 'cs-1',
          counterLabel: 'Quầy 02',
        },
      })
    );

    const ticket = await callNextTicket({ serviceId: 'svc-1', counterLabel: 'Quầy 02' });

    expect(ticket).toMatchObject({
      id: 't-1',
      ticketCode: 'A-001',
      status: 'CALLING',
      counterStaffId: 'cs-1',
      counterLabel: 'Quầy 02',
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/queue/call-next',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceId: 'svc-1', counterLabel: 'Quầy 02' }),
      })
    );
  });

  it('posts every ticket transition to its encoded BFF route and returns the updated ticket', async () => {
    const ticketPayload = { id: 't 1', ticketCode: 'A-001', status: 'CALLING' };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockImplementation(async () => jsonResponse({ success: true, data: ticketPayload }));

    await expect(
      recallTicket('t 1', { expectedVersion: 2, counterLabel: 'Quầy 02' })
    ).resolves.toMatchObject({ id: 't 1' });
    await expect(serveTicket('t 1', { expectedVersion: 3 })).resolves.toMatchObject({ id: 't 1' });
    await expect(completeTicket('t 1', { expectedVersion: 4 })).resolves.toMatchObject({
      id: 't 1',
    });
    await expect(markTicketNoShow('t 1', { expectedVersion: 5 })).resolves.toMatchObject({
      id: 't 1',
    });

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/queue/tickets/t%201/recall',
      '/api/counter/queue/tickets/t%201/serve',
      '/api/counter/queue/tickets/t%201/complete',
      '/api/counter/queue/tickets/t%201/no-show',
    ]);
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      expectedVersion: 2,
      counterLabel: 'Quầy 02',
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
      expectedVersion: 3,
    });
  });

  it('surfaces transition conflicts with status and error code', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'QUEUE_012',
          message: 'Phiếu thứ tự đã được thay đổi bởi thao tác khác.',
        },
        409
      )
    );

    await expect(completeTicket('t-1', { expectedVersion: 1 })).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 409,
      errorCode: 'QUEUE_012',
      message: 'Phiếu thứ tự đã được thay đổi bởi thao tác khác.',
    });
  });

  it('rejects malformed transition payloads and maps network failures to plain Vietnamese', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 't-1' } }));

    await expect(callNextTicket({ serviceId: 'svc-1' })).rejects.toThrow(
      'Không thể đọc thông tin phiếu thứ tự sau khi cập nhật. Vui lòng làm mới bảng điều phối.'
    );

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(recallTicket('t-1', { expectedVersion: 1 })).rejects.toThrow(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('bad', { status: 500 }));
    await expect(serveTicket('t-1', { expectedVersion: 1 })).rejects.toMatchObject({
      status: 500,
      message: 'Không thể thực hiện thao tác. Vui lòng thử lại.',
    });

    const abortError = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortError);
    await expect(markTicketNoShow('t-1', { expectedVersion: 1 })).rejects.toBe(abortError);
  });

  it('deduplicates concurrent POST /api/auth/refresh calls on 401 SYS_008 and retries both callers once', async () => {
    let snapshotAttempts = 0;
    let servicesAttempts = 0;
    let refreshAttempts = 0;
    let resolveRefresh: (response: Response) => void = () => {};
    const refreshResponsePromise = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        refreshAttempts += 1;
        return refreshResponsePromise;
      }
      if (url.startsWith('/api/counter/snapshot')) {
        snapshotAttempts += 1;
        if (snapshotAttempts === 1) {
          return jsonResponse(
            {
              success: false,
              errorCode: 'SYS_008',
              message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
            },
            401
          );
        }
        return jsonResponse({
          success: true,
          data: {
            board: {
              workDate: '2026-12-20',
              serviceId: 'svc-1',
              waitingTickets: [snapshotPayload],
              callingTickets: [],
              servingTickets: [],
              completedTickets: [],
              servicePoints: [],
            },
            appointments: [],
            tickets: [],
            serverTimeUtc: '2026-12-20T10:00:00.000Z',
          },
        });
      }
      if (url === '/api/counter/services') {
        servicesAttempts += 1;
        if (servicesAttempts === 1) {
          return jsonResponse(
            {
              success: false,
              errorCode: 'SYS_008',
              message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
            },
            401
          );
        }
        return jsonResponse({ success: true, data: [service] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const snapshotPromise = fetchCounterSnapshot('svc-1');
    const servicesPromise = fetchCounterServices();

    await Promise.resolve();
    await Promise.resolve();
    resolveRefresh(jsonResponse({ success: true }, 200));

    const [snapshot, loadedServices] = await Promise.all([snapshotPromise, servicesPromise]);

    expect(refreshAttempts).toBe(1);
    expect(snapshotAttempts).toBe(2);
    expect(servicesAttempts).toBe(2);
    expect(snapshot.board.waitingTickets[0]?.ticketCode).toBe('A-001');
    expect(loadedServices).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/refresh',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
    );
  });

  it('throws 401 CounterApiError without retrying when POST /api/auth/refresh returns 401 AUTH_005', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_008',
            message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
          },
          401
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'AUTH_005',
            message: 'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
          },
          401
        )
      );

    await expect(fetchCounterSnapshot('svc-1')).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 401,
      errorCode: 'SYS_008',
    });

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/snapshot?serviceId=svc-1',
      '/api/auth/refresh',
    ]);
  });

  it('never retries more than once when the retried request still returns HTTP 401', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_008',
            message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
          },
          401
        )
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }, 200))
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_008',
            message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
          },
          401
        )
      );

    await expect(fetchCounterSnapshot('svc-1')).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 401,
      errorCode: 'SYS_008',
    });

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/snapshot?serviceId=svc-1',
      '/api/auth/refresh',
      '/api/counter/snapshot?serviceId=svc-1',
    ]);
  });

  it('retries POST mutations once after 401 SYS_008 refresh but never retries network failures', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_008',
            message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
          },
          401
        )
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }, 200))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            id: 't-1',
            ticketCode: 'A-001',
            status: 'CALLING',
            counterStaffId: 'cs-1',
            counterLabel: 'Quầy 02',
          },
        })
      );

    const ticket = await callNextTicket({ serviceId: 'svc-1', counterLabel: 'Quầy 02' });
    expect(ticket.ticketCode).toBe('A-001');
    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/queue/call-next',
      '/api/auth/refresh',
      '/api/counter/queue/call-next',
    ]);

    fetchSpy.mockClear();
    fetchSpy.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(callNextTicket({ serviceId: 'svc-1', counterLabel: 'Quầy 02' })).rejects.toThrow(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('reassigns a Queue Ticket Service Point through PATCH with the OpenAPI payload', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...snapshotPayload, status: 'WAITING', version: 3, providerId: 'sp-2' },
      })
    );

    const ticket = await reassignTicketServicePoint('t 1', {
      providerId: 'sp-2',
      reason: 'Điểm phục vụ đang bận',
      expectedVersion: 2,
    });

    expect(ticket).toMatchObject({ id: 't-1', providerId: 'sp-2', version: 3 });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/queue/tickets/t%201/provider',
      expect.objectContaining({
        method: 'PATCH',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      })
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      providerId: 'sp-2',
      reason: 'Điểm phục vụ đang bận',
      expectedVersion: 2,
    });
  });

  it('immediately admits a Queue Ticket through its intake route with optimistic version', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...snapshotPayload, status: 'SERVING', version: 4, providerId: 'sp-2' },
      })
    );

    const ticket = await immediateIntakeTicket('t 1', { autoRoute: true, expectedVersion: 3 });

    expect(ticket).toMatchObject({ id: 't-1', status: 'SERVING', version: 4 });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/queue/tickets/t%201/immediate-intake',
      expect.objectContaining({ method: 'POST' })
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      autoRoute: true,
      expectedVersion: 3,
    });
  });

  it('surfaces reassignment and immediate intake conflicts with status and error code', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_012',
            message: 'Phiếu thứ tự đã được thay đổi bởi thao tác khác.',
          },
          409
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_010',
            message: 'Điểm phục vụ được chọn hiện không khả dụng.',
          },
          409
        )
      );

    await expect(
      reassignTicketServicePoint('t-1', { providerId: 'sp-2', expectedVersion: 1 })
    ).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 409,
      errorCode: 'QUEUE_012',
    });

    await expect(immediateIntakeTicket('t-1', { providerId: 'sp-2' })).rejects.toMatchObject({
      status: 409,
      errorCode: 'QUEUE_010',
    });
  });

  it('maps reassignment and immediate intake failures to plain Vietnamese fallbacks', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('bad', { status: 500 }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 't-1' } }));

    await expect(reassignTicketServicePoint('t-1', { autoRoute: true })).rejects.toMatchObject({
      status: 500,
      message: 'Không thể chuyển Điểm phục vụ phụ trách. Vui lòng thử lại.',
    });

    await expect(immediateIntakeTicket('t-1', { autoRoute: true })).rejects.toThrow(
      'Không thể đọc thông tin phiếu thứ tự sau khi cập nhật. Vui lòng làm mới bảng điều phối.'
    );

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(immediateIntakeTicket('t-1', { autoRoute: true })).rejects.toThrow(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );
  });
});
