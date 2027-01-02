import { CustomerAuthApiError } from '@/features/customer-auth/customer-otp-client';
import {
  clearWidgetClosureToken,
  getWidgetClosureToken,
  getWidgetLookupAttestation,
  setWidgetClosureToken,
} from '@/features/widget/widget-session-closure';

import {
  BookingApiError,
  createBookingAppointment,
  fetchAvailableSlots,
  fetchServicePointDirectory,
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

  it('fetches service point directory for a tenant and service', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          servicePointSelectionMode: 'OPTIONAL',
          minLeadTimeHours: 2,
          maxAdvanceBookingDays: 14,
          cancellationDeadlineHours: 12,
          windowDates: ['2026-12-11', '2026-12-12'],
          servicePoints: [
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

    const data = await fetchServicePointDirectory('pk-alpha', 'svc-1', { fromDate: '2026-12-11' });
    expect(data.servicePoints).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/public/pk-alpha/service-points?serviceId=svc-1&fromDate=2026-12-11',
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
    await expect(fetchServicePointDirectory('pk-alpha', 'svc-1')).rejects.toMatchObject({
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

    const verifyRes = await verifyDelegatedBookingOtp(
      {
        tenantCode: 'pk-alpha',
        email: 'ban@example.vn',
        otp: '123456',
      },
      { widgetHostOrigin: 'http://localhost:3100' }
    );
    expect(verifyRes.verifiedEmail).toBe('ban@example.vn');
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/auth/customer/booking-contact/otp/verify',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-NextTurn-Widget-Origin': 'http://localhost:3100',
        }),
      })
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

  it('attaches X-NextTurn-Widget-Session on hold/release/create and stores lookupAttestationToken in closure', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.widget.closure');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            slotId: 'slot-1',
            holdingToken: 'tok-w-1',
            holdingExpiresAt: '2026-12-20 09:10:00',
            status: 'HOLDING',
          },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { released: true } }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            appointment: {
              appointmentCode: 'APT-20261220-0009',
              tenantCode: 'pk-alpha',
              tenantName: 'Phòng khám Alpha',
              serviceId: 'svc-1',
              serviceCode: 'SVC-01',
              serviceName: 'Khám tổng quát',
              slotId: 'slot-1',
              workDate: '2026-12-20',
              slotStart: '09:00:00',
              slotEnd: '09:30:00',
              customerName: 'Nguyễn Văn Khách',
              customerPhoneMasked: '090****567',
              requestedProviderId: null,
              requestedProviderCode: null,
              requestedProviderName: null,
              status: 'CONFIRMED',
              canModify: true,
              createdAt: '2026-12-13T10:00:00.000Z',
              bookedFor: 'self',
            },
            session: {
              tenantCode: 'pk-alpha',
              ledgerScope: 'scope-w',
              verifiedEmail: 'khach@example.com',
              claimedPhone: '0901234567',
              source: 'widget',
              issuedAt: '2026-12-13T10:00:00.000Z',
              expiresAt: '2026-12-13T10:30:00.000Z',
            },
            lookupAttestationToken: 'v1.lookup.attestation',
          },
        })
      );

    await holdBookingSlot('pk-alpha', 'slot-1');
    await releaseBookingSlot('pk-alpha', 'slot-1', 'tok-w-1');
    await createBookingAppointment('pk-alpha', {
      slotId: 'slot-1',
      holdingToken: 'tok-w-1',
      customerName: 'Nguyễn Văn Khách',
      customerPhone: '0901234567',
      customerEmail: 'khach@example.com',
    });

    for (const call of fetchSpy.mock.calls) {
      expect(new Headers(call[1]?.headers).get('X-NextTurn-Widget-Session')).toBe(
        'v1.widget.closure'
      );
    }
    expect(getWidgetLookupAttestation('pk-alpha', 'APT-20261220-0009')).toBe(
      'v1.lookup.attestation'
    );
    clearWidgetClosureToken('pk-alpha');
  });

  it('parses future HTTP-date Retry-After and resolves max 429 cooldown seconds on delegated OTP send', async () => {
    const futureDateHeader = new Date(Date.now() + 75_000).toUTCString();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ một chút trước khi yêu cầu mã xác thực mới.',
        }),
        {
          status: 429,
          headers: { 'content-type': 'application/json', 'Retry-After': futureDateHeader },
        }
      )
    );

    try {
      await sendDelegatedBookingOtp({ tenantCode: 'pk-alpha', email: 'ban@example.vn' });
      throw new Error('Expected 429 rejection');
    } catch (error) {
      expect(error).toMatchObject({ status: 429, errorCode: 'AUTH_017' });
      const retryAfter = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
      expect(retryAfter).toBeGreaterThanOrEqual(73);
      expect(retryAfter).toBeLessThanOrEqual(77);
    }

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_001',
          message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 180 giây.',
          retryAfterSeconds: 45,
        }),
        {
          status: 429,
          headers: { 'content-type': 'application/json', 'Retry-After': '90' },
        }
      )
    );

    await expect(
      sendDelegatedBookingOtp({ tenantCode: 'pk-alpha', email: 'ban@example.vn' })
    ).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 180,
    });
  });

  it('throws CustomerAuthApiError with SYS_001 on non-JSON verifyDelegatedBookingOtp responses and keeps widget closure token untouched', async () => {
    clearWidgetClosureToken('pk-alpha');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>502 Bad Gateway</html>', { status: 502 }))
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
            ephemeralToken: 'should-not-be-stored',
          },
        })
      );

    let caught: unknown;
    try {
      await verifyDelegatedBookingOtp({
        tenantCode: 'pk-alpha',
        email: 'ban@example.vn',
        otp: '123456',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CustomerAuthApiError);
    expect(caught).toMatchObject({
      status: 502,
      errorCode: 'SYS_001',
    });

    const session = await verifyDelegatedBookingOtp({
      tenantCode: 'pk-alpha',
      email: 'ban@example.vn',
      otp: '123456',
    });
    expect(session.verifiedEmail).toBe('ban@example.vn');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(getWidgetClosureToken('pk-alpha')).toBeNull();
  });
});
