import {
  BookingApiError,
  createBookingAppointment,
  fetchAvailableSlots,
  fetchSpecialistDirectory,
  holdBookingSlot,
  releaseBookingSlot,
  sendDelegatedBookingOtp,
  verifyDelegatedBookingOtp,
} from './booking-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('booking-client', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches specialist directory for a tenant and service', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          specialistSelectionMode: 'OPTIONAL',
          minLeadTimeHours: 2,
          maxAdvanceBookingDays: 14,
          cancellationDeadlineHours: 12,
          windowDates: ['2026-12-11', '2026-12-12'],
          specialists: [
            {
              id: 'sp-1',
              staffCode: 'STF-1',
              fullName: 'Bác sĩ Lan',
              availableDates: ['2026-12-12'],
            },
          ],
        },
      })
    );

    const data = await fetchSpecialistDirectory('pk-alpha', 'svc-1', { fromDate: '2026-12-11' });
    expect(data.specialists).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/public/pk-alpha/specialists?serviceId=svc-1&fromDate=2026-12-11',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
  });

  it('fetches available slots and surfaces APPT_009 as BookingApiError', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'APPT_009',
          message: 'Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn.',
        },
        404
      )
    );

    await expect(fetchAvailableSlots('pk-alpha', 'svc-1', '2026-12-12')).rejects.toMatchObject({
      name: 'BookingApiError',
      status: 404,
      errorCode: 'APPT_009',
    });
  });

  it('holds and releases slots via BFF routes with same-origin credentials', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            slotId: 'slot-1',
            holdingToken: 'tok-1',
            holdingExpiresAt: '2026-12-12 09:10:00',
            status: 'HOLDING',
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { released: true } }));

    const held = await holdBookingSlot('pk-alpha', 'slot-1');
    expect(held.holdingToken).toBe('tok-1');

    await releaseBookingSlot('pk-alpha', 'slot-1', 'tok-1');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/public/pk-alpha/slots/slot-1/release',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ holdingToken: 'tok-1' }),
      })
    );
  });

  it('submits appointment creation and surfaces SYS_002 field errors or APPT_017', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_002',
            message: 'Dữ liệu không hợp lệ.',
            data: { customerEmail: 'Email đặt lịch phải trùng với email đã xác minh.' },
          },
          400
        )
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: true,
            data: {
              appointment: {
                appointmentCode: 'APT-20261212-0001',
                tenantCode: 'pk-alpha',
                tenantName: 'Phòng khám Alpha',
                serviceId: 'svc-1',
                serviceCode: 'SVC-1',
                serviceName: 'Khám tổng quát',
                slotId: 'slot-1',
                workDate: '2026-12-12',
                slotStart: '09:00:00',
                slotEnd: '09:30:00',
                customerName: 'Nguyễn Văn An',
                customerPhoneMasked: '090****567',
                status: 'CONFIRMED',
                canModify: true,
                createdAt: '2026-12-11T10:00:00Z',
                bookedFor: 'self',
              },
              session: {
                tenantCode: 'pk-alpha',
                ledgerScope: 'scope-1',
                verifiedEmail: 'an@example.vn',
                claimedPhone: '0901234567',
                source: 'otp',
                issuedAt: '2026-12-11T10:00:00Z',
                expiresAt: '2027-01-15T10:00:00Z',
              },
            },
          },
          201
        )
      );

    await expect(
      createBookingAppointment('pk-alpha', {
        slotId: 'slot-1',
        holdingToken: 'tok-1',
        customerName: 'Nguyễn Văn An',
        customerPhone: '0901234567',
        customerEmail: 'other@example.vn',
      })
    ).rejects.toMatchObject({
      errorCode: 'SYS_002',
      fieldErrors: { customerEmail: 'Email đặt lịch phải trùng với email đã xác minh.' },
    } satisfies Partial<BookingApiError>);

    const created = await createBookingAppointment('pk-alpha', {
      slotId: 'slot-1',
      holdingToken: 'tok-1',
      customerName: 'Nguyễn Văn An',
      customerPhone: '0901234567',
      customerEmail: 'an@example.vn',
    });

    expect(created.appointment.appointmentCode).toBe('APT-20261212-0001');
    expect(created.session.claimedPhone).toBe('0901234567');
  });

  it('throws BookingApiError on network failures, malformed JSON, and invalid response contracts', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    await expect(fetchSpecialistDirectory('pk-alpha', 'svc-1')).rejects.toMatchObject({
      status: 503,
      errorCode: 'SYS_001',
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>bad</html>', { status: 502 }));
    await expect(fetchAvailableSlots('pk-alpha', 'svc-1', '2026-12-12')).rejects.toMatchObject({
      status: 502,
      errorCode: 'SYS_001',
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { invalid: true } }));
    await expect(holdBookingSlot('pk-alpha', 'slot-1')).rejects.toMatchObject({
      status: 502,
      errorCode: 'SYS_001',
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: false, message: 'Không thể hủy' }, 400));
    await expect(releaseBookingSlot('pk-alpha', 'slot-1', 'tok-1')).rejects.toMatchObject({
      status: 400,
      message: 'Không thể hủy',
    });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    await expect(
      createBookingAppointment('pk-alpha', {
        slotId: 'slot-1',
        holdingToken: 'tok-1',
        customerName: 'Nguyễn Văn An',
        customerPhone: '0901234567',
        customerEmail: 'an@example.vn',
      })
    ).rejects.toMatchObject({ status: 503, errorCode: 'SYS_001' });
  });

  it('sends and verifies delegated booking OTP via booking-contact endpoints and sends bookingMode on delegated hold', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            email: 'ban@example.vn',
            expiresInSeconds: 300,
            resendCooldownSeconds: 60,
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            status: 'authenticated',
            session: {
              tenantCode: 'pk-alpha',
              ledgerScope: 'scope-recipient-1',
              verifiedEmail: 'ban@example.vn',
              source: 'otp',
              issuedAt: '2026-12-12T08:00:00.000Z',
              expiresAt: '2026-12-12T08:15:00.000Z',
            },
          },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            slotId: 'slot-1',
            holdingToken: 'hold-tok-delegated',
            holdingExpiresAt: '2026-12-12 09:10:00',
            status: 'HOLDING',
          },
        })
      );

    const sendRes = await sendDelegatedBookingOtp({
      tenantCode: 'pk-alpha',
      email: 'ban@example.vn',
    });
    expect(sendRes.email).toBe('ban@example.vn');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      '/api/auth/customer/booking-contact/otp/send',
      expect.objectContaining({ method: 'POST' })
    );

    const verifyRes = await verifyDelegatedBookingOtp({
      tenantCode: 'pk-alpha',
      email: 'ban@example.vn',
      otp: '123456',
    });
    expect(verifyRes.verifiedEmail).toBe('ban@example.vn');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/auth/customer/booking-contact/otp/verify',
      expect.objectContaining({ method: 'POST' })
    );

    const holdRes = await holdBookingSlot('pk-alpha', 'slot-1', { bookingMode: 'delegated' });
    expect(holdRes.holdingToken).toBe('hold-tok-delegated');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      3,
      '/api/public/pk-alpha/slots/slot-1/hold',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ bookingMode: 'delegated' }),
      })
    );
  });
});
