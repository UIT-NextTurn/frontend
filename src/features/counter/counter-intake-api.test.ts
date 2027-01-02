import {
  cancelCounterAppointment,
  checkInDeskAppointment,
  fetchCounterAppointments,
  fetchCounterReceptionPoints,
  fetchCounterReceptionQr,
  fetchCounterRescheduleSlots,
  immediateIntakeAppointment,
  issueDeskWalkIn,
  reassignAppointmentServicePoint,
  rescheduleCounterAppointment,
} from './counter-intake-api';

const point = {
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
};

const receptionQr = {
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
  issuedAt: null,
  expiresAt: null,
  remainingSeconds: 42,
};

const ticket = {
  id: 't-1',
  ticketCode: 'A-001',
  status: 'WAITING',
  serviceId: 'svc-1',
  receptionPointId: 'rp-1',
  receptionPointName: 'Sảnh chính',
};

const appointment = {
  id: 'apt-1',
  appointmentCode: 'APT-20261220-0001',
  serviceId: 'svc-1',
  workDate: '2026-12-20',
  status: 'CONFIRMED',
};

const slot = {
  id: 'slot-1',
  serviceId: 'svc-1',
  serviceName: 'Khám tổng quát',
  workDate: '2026-12-20',
  slotStart: '09:00:00',
  slotEnd: '09:30:00',
  capacityPerSlot: 2,
  bookedCount: 0,
  availableCount: 2,
  status: 'AVAILABLE',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('counter intake client API', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches Reception Points and Reception QR payloads through the Counter BFF', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: [point] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: receptionQr }));

    await expect(fetchCounterReceptionPoints()).resolves.toEqual([point]);
    await expect(fetchCounterReceptionQr(' rp-1 ')).resolves.toEqual(receptionQr);

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      '/api/counter/reception-points',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      })
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/counter/reception-points/rp-1/qr',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('submits Appointment check-in with either appointmentId or qrToken', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: ticket }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: ticket }));

    await expect(
      checkInDeskAppointment({
        receptionPointId: ' rp-1 ',
        appointmentId: ' APT-20261220-0001 ',
      })
    ).resolves.toMatchObject({ ticketCode: 'A-001' });

    await expect(
      checkInDeskAppointment({
        receptionPointId: 'rp-1',
        qrToken: ' qr-token ',
        appointmentId: '   ',
      })
    ).resolves.toMatchObject({ ticketCode: 'A-001' });

    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      '/api/counter/intake/appointment',
      expect.objectContaining({
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      })
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      receptionPointId: 'rp-1',
      appointmentId: 'APT-20261220-0001',
    });
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
      receptionPointId: 'rp-1',
      qrToken: 'qr-token',
    });
  });

  it('submits Walk-in issuance with optional serviceId and customerName only when present', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: ticket }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: ticket }));

    await issueDeskWalkIn({
      receptionPointId: 'rp-1',
      serviceId: ' svc-1 ',
      customerPhone: ' 0901234567 ',
      customerName: ' Nguyễn Văn A ',
    });
    await issueDeskWalkIn({
      receptionPointId: 'rp-1',
      customerPhone: '0901234568',
      serviceId: ' ',
      customerName: ' ',
    });

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/intake/walk-in',
      '/api/counter/intake/walk-in',
    ]);
    expect(fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      {
        receptionPointId: 'rp-1',
        customerPhone: '0901234567',
        serviceId: 'svc-1',
        customerName: 'Nguyễn Văn A',
      },
      { receptionPointId: 'rp-1', customerPhone: '0901234568' },
    ]);
  });

  it('fetches Appointments with tenantTimeZone and reschedule slots through their BFF routes', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: [appointment],
          tenantTimeZone: 'America/Los_Angeles',
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: [appointment] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: [slot] }));

    const fetchedWithTz = await fetchCounterAppointments();
    expect(fetchedWithTz.tenantTimeZone).toBe('America/Los_Angeles');
    expect(fetchedWithTz.appointments).toHaveLength(1);
    expect(fetchedWithTz.appointments[0]).toMatchObject(appointment);

    const fetchedDefaultTz = await fetchCounterAppointments();
    expect(fetchedDefaultTz.tenantTimeZone).toBe('UTC');
    expect(fetchedDefaultTz.appointments).toHaveLength(1);

    await expect(
      fetchCounterRescheduleSlots('pk alpha', ' svc-1 ', ' 2026-12-20 ')
    ).resolves.toEqual([slot]);

    expect(fetchSpy.mock.calls[0]?.[0]).toBe('/api/counter/appointments');
    expect(fetchSpy.mock.calls[2]?.[0]).toBe(
      '/api/public/pk%20alpha/slots?serviceId=svc-1&appointmentDate=2026-12-20'
    );
  });

  it('cancels and reschedules Appointments with staff-privilege BFF endpoints', async () => {
    const cancelled = { ...appointment, status: 'CANCELLED' };
    const rescheduled = { ...appointment, slotId: 'slot-2' };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelled }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelled }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: rescheduled }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: rescheduled }));

    await cancelCounterAppointment('apt-1', {
      cancellationReason: ' Khách bận ',
      customerPhone: ' 0901234567 ',
    });
    await cancelCounterAppointment('apt-1', { cancellationReason: ' ' });
    await rescheduleCounterAppointment('apt 1', {
      newSlotId: ' slot-2 ',
      holdingToken: ' hold-1 ',
      customerPhone: '0901234567',
    });
    await rescheduleCounterAppointment('apt-1', {
      newSlotId: 'slot-2',
      holdingToken: '',
      customerPhone: ' ',
    });

    expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
      '/api/counter/appointments/apt-1/cancel',
      '/api/counter/appointments/apt-1/cancel',
      '/api/counter/appointments/apt%201/reschedule',
      '/api/counter/appointments/apt-1/reschedule',
    ]);
    expect(fetchSpy.mock.calls.map(([, init]) => init?.method)).toEqual([
      'POST',
      'POST',
      'PUT',
      'PUT',
    ]);
    expect(fetchSpy.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
      { cancellationReason: 'Khách bận', customerPhone: '0901234567' },
      {},
      { newSlotId: 'slot-2', holdingToken: 'hold-1', customerPhone: '0901234567' },
      { newSlotId: 'slot-2' },
    ]);
  });

  it('throws CounterApiError with message, field errors, and meta on BFF failures', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'TICKET_012',
          message: 'Sớm quá',
          data: { appointmentId: 'Sai mã' },
          meta: { slotStart: '09:00:00', earliestCheckInAt: '08:45:00' },
        },
        400
      )
    );

    await expect(
      checkInDeskAppointment({ receptionPointId: 'rp-1', appointmentId: 'APT-1' })
    ).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 400,
      errorCode: 'TICKET_012',
      message: 'Sớm quá',
      fieldErrors: { appointmentId: 'Sai mã' },
      meta: { slotStart: '09:00:00', earliestCheckInAt: '08:45:00' },
    });
  });

  it('falls back to operation fallback messages when error JSON or message is missing', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('not-json', { status: 502 }))
      .mockResolvedValueOnce(jsonResponse({ success: false }, 503))
      .mockResolvedValueOnce(jsonResponse({ success: false, data: 'not-map', meta: 'bad' }, 400));

    await expect(fetchCounterReceptionPoints()).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 502,
      message: 'Không thể tải danh sách Điểm tiếp đón. Vui lòng thử lại.',
    });
    await expect(fetchCounterAppointments()).rejects.toMatchObject({
      status: 503,
      message: 'Không thể tải danh sách lịch hẹn. Vui lòng thử lại.',
    });
    await expect(
      rescheduleCounterAppointment('apt-1', { newSlotId: 'slot-2' })
    ).rejects.toMatchObject({
      status: 400,
      message: 'Không thể đổi khung giờ lịch hẹn. Vui lòng thử lại.',
    });
  });

  it('maps network failures to plain Vietnamese and rethrows aborts', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(fetchCounterReceptionQr('rp-1')).rejects.toThrow(
      'Không thể kết nối đến máy chủ. Vui lòng thử lại.'
    );

    const abortError = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(abortError);
    await expect(fetchCounterReceptionPoints()).rejects.toBe(abortError);
  });

  it('rejects malformed successful payloads with plain Vietnamese errors', async () => {
    const invalidCases: Array<{ run: () => Promise<unknown>; message: string }> = [
      {
        run: () => fetchCounterReceptionPoints(),
        message: 'Dữ liệu Điểm tiếp đón trả về không hợp lệ. Vui lòng thử lại.',
      },
      {
        run: () => fetchCounterReceptionQr('rp-1'),
        message: 'Dữ liệu mã QR trả về không hợp lệ. Vui lòng thử lại.',
      },
      {
        run: () => checkInDeskAppointment({ receptionPointId: 'rp-1', appointmentId: 'APT-1' }),
        message: 'Không thể đọc thông tin phiếu thứ tự sau khi phát hành. Vui lòng thử lại.',
      },
      {
        run: () =>
          issueDeskWalkIn({
            receptionPointId: 'rp-1',
            serviceId: 'svc-1',
            customerPhone: '0901234567',
          }),
        message: 'Không thể đọc thông tin phiếu thứ tự sau khi phát hành. Vui lòng thử lại.',
      },
      {
        run: () => fetchCounterAppointments(),
        message: 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.',
      },
      {
        run: () => cancelCounterAppointment('apt-1', {}),
        message: 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.',
      },
      {
        run: () => rescheduleCounterAppointment('apt-1', { newSlotId: 'slot-2' }),
        message: 'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.',
      },
      {
        run: () => fetchCounterRescheduleSlots('pk-alpha', 'svc-1', '2026-12-20'),
        message: 'Dữ liệu khung giờ trống trả về không hợp lệ. Vui lòng thử lại.',
      },
    ];

    const fetchSpy = jest.spyOn(global, 'fetch');
    for (const testCase of invalidCases) {
      fetchSpy.mockResolvedValueOnce(jsonResponse({ success: true, data: { bad: true } }));
      await expect(testCase.run()).rejects.toThrow(testCase.message);
    }
  });

  it('reassigns an Appointment Service Point through PATCH with the OpenAPI payload', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...appointment, requestedProviderId: 'sp-2' } })
      );

    const reassigned = await reassignAppointmentServicePoint('apt 1', {
      providerId: 'sp-2',
      reason: 'Điểm phục vụ hiện tại đang bận',
    });

    expect(reassigned).toMatchObject({ id: 'apt-1', requestedProviderId: 'sp-2' });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/appointments/apt%201/provider',
      expect.objectContaining({
        method: 'PATCH',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      })
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      providerId: 'sp-2',
      reason: 'Điểm phục vụ hiện tại đang bận',
    });
  });

  it('immediately admits an arriving Appointment through its intake route', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...ticket, status: 'SERVING', appointmentId: 'apt-1' },
      })
    );

    const admitted = await immediateIntakeAppointment({
      appointmentId: 'APT-20261220-0001',
      providerId: 'sp-2',
      receptionQrToken: 'reception-token',
      counterLabel: 'Quầy 01',
    });

    expect(admitted).toMatchObject({ id: 't-1', status: 'SERVING', appointmentId: 'apt-1' });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/counter/intake/immediate-intake',
      expect.objectContaining({ method: 'POST' })
    );
    expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
      appointmentId: 'APT-20261220-0001',
      providerId: 'sp-2',
      receptionQrToken: 'reception-token',
      counterLabel: 'Quầy 01',
    });
  });

  it('surfaces reassignment and immediate intake conflicts with code and meta', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_010',
            message: 'Điểm phục vụ được chọn hiện không khả dụng.',
          },
          409
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'TICKET_012',
            message: 'Chưa đến thời điểm check-in cho lịch hẹn này.',
            meta: { earliestCheckInAt: '08:45:00' },
          },
          400
        )
      );

    await expect(
      reassignAppointmentServicePoint('apt-1', { providerId: 'sp-2' })
    ).rejects.toMatchObject({
      name: 'CounterApiError',
      status: 409,
      errorCode: 'QUEUE_010',
    });

    await expect(
      immediateIntakeAppointment({ appointmentId: 'APT-1', autoRoute: true })
    ).rejects.toMatchObject({
      status: 400,
      errorCode: 'TICKET_012',
      meta: { earliestCheckInAt: '08:45:00' },
    });
  });

  it('maps reassignment and immediate intake failures to plain Vietnamese fallbacks', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('not-json', { status: 502 }))
      .mockResolvedValueOnce(new Response('not-json', { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { bad: true } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { bad: true } }));

    await expect(
      reassignAppointmentServicePoint('apt-1', { autoRoute: true })
    ).rejects.toMatchObject({
      status: 502,
      message: 'Không thể chuyển Điểm phục vụ cho lịch hẹn. Vui lòng thử lại.',
    });
    await expect(immediateIntakeAppointment({ appointmentId: 'APT-1' })).rejects.toMatchObject({
      status: 503,
      message: 'Không thể tiếp nhận ngay khách đặt lịch vào phục vụ. Vui lòng thử lại.',
    });

    await expect(reassignAppointmentServicePoint('apt-1', { autoRoute: true })).rejects.toThrow(
      'Dữ liệu lịch hẹn trả về không hợp lệ. Vui lòng thử lại.'
    );
    await expect(immediateIntakeAppointment({ appointmentId: 'APT-1' })).rejects.toThrow(
      'Không thể đọc thông tin phiếu thứ tự sau khi phát hành. Vui lòng thử lại.'
    );
  });
});
