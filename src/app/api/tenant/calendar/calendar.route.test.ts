/**
 * @jest-environment node
 */

import { GET as GET_SETTINGS, PUT as PUT_SETTINGS } from './settings/route';
import { PUT as PUT_CANCEL } from './shifts/[shiftId]/cancel/route';
import * as shiftByIdRoute from './shifts/[shiftId]/route';
import { GET as GET_SHIFTS, POST as POST_SHIFTS } from './shifts/route';
import { GET as GET_SLOTS } from './slots/route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubTenantAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'tenant-admin-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'ta-1',
          email: 'admin@pk-alpha.vn',
          fullName: 'Nguyễn Văn An',
          primaryRole: 'TENANT_ADMIN',
          roles: ['TENANT_ADMIN'],
          tenantCode: 'pk-alpha',
        }),
      };
    }
    return undefined;
  });
}

describe('/api/tenant/calendar BFF routes', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.local:8080';
    stubTenantAdmin();
  });

  afterEach(() => {
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  it('never exposes DELETE on /api/tenant/calendar/shifts/[shiftId]', () => {
    expect('DELETE' in shiftByIdRoute).toBe(false);
  });

  it('maps 500 SYS_005 on PUT /shifts/[shiftId]/cancel to the exact ISS-008 recovery copy', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_005',
          message: 'Foreign key constraint violation on slot_id',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await PUT_CANCEL(
      new Request('http://localhost:3000/api/tenant/calendar/shifts/sh-1/cancel', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ shiftId: 'sh-1' }) }
    );

    expect(response.status).toBe(500);
    const json = await response.json();
    expect(json.message).toBe(
      'Không thể hủy ca vì ca đã có lịch sử lịch hẹn. Vui lòng chỉnh sửa giờ hoặc liên hệ hỗ trợ kỹ thuật.'
    );
  });

  it('maps CAL_010 and CAL_020 into Vietnamese copy using Điểm phục vụ and zero raw codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CAL_020',
          message: 'Staff is not SPECIALIST',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    const cal20Resp = await POST_SHIFTS(
      new Request('http://localhost:3000/api/tenant/calendar/shifts', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          staffId: 'stf-1',
          serviceId: 'svc-1',
          workDate: '2026-12-21',
          shiftStart: '08:00',
          shiftEnd: '12:00',
        }),
      })
    );
    expect(cal20Resp.status).toBe(400);
    const cal20Json = await cal20Resp.json();
    expect(cal20Json.message).toContain('Điểm phục vụ');
    expect(cal20Json.message).not.toContain('SPECIALIST');
    expect(cal20Json.message).not.toContain('CAL_020');
  });

  it('proxies GET /shifts, GET /slots, GET /settings, and validates PUT /settings', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const shiftsResp = await GET_SHIFTS(
      new Request(
        'http://localhost:3000/api/tenant/calendar/shifts?startDate=2026-12-21&endDate=2026-12-27'
      )
    );
    expect(shiftsResp.status).toBe(200);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const slotsResp = await GET_SLOTS(
      new Request(
        'http://localhost:3000/api/tenant/calendar/slots?serviceId=svc-1&workDate=2026-12-21&availableOnly=false'
      )
    );
    expect(slotsResp.status).toBe(200);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 30,
            cancellationDeadlineHours: 12,
            specialistSelectionMode: 'OPTIONAL',
            updatedAt: '2026-12-19 01:00:00',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const settingsResp = await GET_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings')
    );
    expect(settingsResp.status).toBe(200);
    const settingsJson = await settingsResp.json();
    expect(settingsJson.data.servicePointSelectionMode).toBe('OPTIONAL');
    expect(settingsJson.data.specialistSelectionMode).toBeUndefined();

    const putFetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 4,
            maxAdvanceBookingDays: 14,
            cancellationDeadlineHours: 6,
            specialistSelectionMode: 'NONE',
            updatedAt: '2026-12-19 02:00:00',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const validPolicyResp = await PUT_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          minLeadTimeHours: 4,
          maxAdvanceBookingDays: 14,
          cancellationDeadlineHours: 6,
          servicePointSelectionMode: 'NONE',
        }),
      })
    );
    expect(validPolicyResp.status).toBe(200);
    expect(JSON.parse(String(putFetchSpy.mock.calls.at(-1)?.[1]?.body))).toEqual({
      minLeadTimeHours: 4,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 6,
      specialistSelectionMode: 'NONE',
    });
    const updatedPolicyJson = await validPolicyResp.json();
    expect(updatedPolicyJson.data.servicePointSelectionMode).toBe('NONE');
    expect(updatedPolicyJson.data.specialistSelectionMode).toBeUndefined();

    const invalidPolicyResp = await PUT_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          minLeadTimeHours: -1,
          maxAdvanceBookingDays: 0,
          cancellationDeadlineHours: -2,
          servicePointSelectionMode: 'NONE',
        }),
      })
    );
    expect(invalidPolicyResp.status).toBe(400);
  });

  it('preserves valid timeZone on GET and PUT /settings and defaults missing or invalid values to UTC', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 30,
            cancellationDeadlineHours: 12,
            specialistSelectionMode: 'OPTIONAL',
            timeZone: 'America/Los_Angeles',
            updatedAt: '2026-12-19 01:00:00',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const validGetResp = await GET_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings')
    );
    expect(validGetResp.status).toBe(200);
    expect((await validGetResp.json()).data.timeZone).toBe('America/Los_Angeles');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 30,
            cancellationDeadlineHours: 12,
            specialistSelectionMode: 'OPTIONAL',
            timeZone: 'Invalid/Timezone',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const invalidGetResp = await GET_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings')
    );
    expect(invalidGetResp.status).toBe(200);
    expect((await invalidGetResp.json()).data.timeZone).toBe('UTC');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 4,
            maxAdvanceBookingDays: 14,
            cancellationDeadlineHours: 6,
            specialistSelectionMode: 'NONE',
            timeZone: 'Asia/Ho_Chi_Minh',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const validPutResp = await PUT_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          minLeadTimeHours: 4,
          maxAdvanceBookingDays: 14,
          cancellationDeadlineHours: 6,
          servicePointSelectionMode: 'NONE',
        }),
      })
    );
    expect(validPutResp.status).toBe(200);
    expect((await validPutResp.json()).data.timeZone).toBe('Asia/Ho_Chi_Minh');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            minLeadTimeHours: 4,
            maxAdvanceBookingDays: 14,
            cancellationDeadlineHours: 6,
            specialistSelectionMode: 'NONE',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const missingPutResp = await PUT_SETTINGS(
      new Request('http://localhost:3000/api/tenant/calendar/settings', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          minLeadTimeHours: 4,
          maxAdvanceBookingDays: 14,
          cancellationDeadlineHours: 6,
          servicePointSelectionMode: 'NONE',
        }),
      })
    );
    expect(missingPutResp.status).toBe(200);
    expect((await missingPutResp.json()).data.timeZone).toBe('UTC');
  });

  it('maps CAL_001 through CAL_007 and CAL_011 to accurate Vietnamese copy without raw codes', async () => {
    const shiftPayload = {
      staffId: 'stf-1',
      serviceId: 'svc-1',
      workDate: '2026-12-21',
      shiftStart: '08:00',
      shiftEnd: '12:00',
    };

    const postShift = () =>
      POST_SHIFTS(
        new Request('http://localhost:3000/api/tenant/calendar/shifts', {
          method: 'POST',
          headers: {
            origin: 'http://localhost:3000',
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
          },
          body: JSON.stringify(shiftPayload),
        })
      );

    const cases: Array<{
      errorCode: string;
      status: number;
      rawMessage: string;
      expectedSubstrings: string[];
      invoke: () => Promise<Response>;
    }> = [
      {
        errorCode: 'CAL_001',
        status: 404,
        rawMessage: 'Nhân viên không tồn tại trong hệ thống hoặc đã bị xóa.',
        expectedSubstrings: ['Không tìm thấy', 'Điểm phục vụ'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_002',
        status: 400,
        rawMessage: 'Nhân viên không ở trạng thái hoạt động.',
        expectedSubstrings: ['Điểm phục vụ', 'ngừng hoạt động'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_003',
        status: 400,
        rawMessage: 'Nhân viên chưa được phân công dịch vụ nào.',
        expectedSubstrings: ['Điểm phục vụ', 'chưa được phân công dịch vụ nào'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_004',
        status: 404,
        rawMessage: 'Dịch vụ không tồn tại hoặc đã bị vô hiệu hóa.',
        expectedSubstrings: ['Dịch vụ', 'không tồn tại'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_005',
        status: 400,
        rawMessage: 'Nhân viên không được phân công phụ trách dịch vụ này.',
        expectedSubstrings: ['Điểm phục vụ', 'chưa được phân công phụ trách dịch vụ này'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_006',
        status: 400,
        rawMessage:
          'Nhân viên phụ trách nhiều dịch vụ. Vui lòng chỉ định cụ thể dịch vụ cho ca làm việc.',
        expectedSubstrings: ['Điểm phục vụ', 'nhiều dịch vụ'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_007',
        status: 400,
        rawMessage: 'Ngày làm việc phải lớn hơn hoặc bằng ngày hiện tại.',
        expectedSubstrings: ['quá khứ'],
        invoke: postShift,
      },
      {
        errorCode: 'CAL_011',
        status: 404,
        rawMessage: 'Ca làm việc không tồn tại trong hệ thống.',
        expectedSubstrings: ['Không tìm thấy ca làm việc'],
        invoke: () =>
          PUT_CANCEL(
            new Request('http://localhost:3000/api/tenant/calendar/shifts/sh-missing/cancel', {
              method: 'PUT',
              headers: {
                origin: 'http://localhost:3000',
                'sec-fetch-site': 'same-origin',
              },
            }),
            { params: Promise.resolve({ shiftId: 'sh-missing' }) }
          ),
      },
    ];

    for (const testCase of cases) {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: testCase.errorCode,
            message: testCase.rawMessage,
          }),
          { status: testCase.status, headers: { 'content-type': 'application/json' } }
        )
      );

      const response = await testCase.invoke();
      expect(response.status).toBe(testCase.status);
      const json = await response.json();
      expect(json.errorCode).toBe(testCase.errorCode);
      for (const expected of testCase.expectedSubstrings) {
        expect(json.message).toContain(expected);
      }
      expect(json.message).not.toMatch(/CAL_\d+/);
      expect(json.message).not.toContain('SPECIALIST');
    }
  });

  it('maps 409 CAL_017 on PUT /shifts/[shiftId]/cancel with and without confirmed appointment count', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CAL_017',
          message:
            'Ca trực hiện có 3 lịch hẹn của khách hàng đã được xác nhận. Vui lòng hủy lịch hẹn hoặc điều chuyển nhân viên thay thế trước khi hủy ca trực này.',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const withCountResp = await PUT_CANCEL(
      new Request('http://localhost:3000/api/tenant/calendar/shifts/sh-1/cancel', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ shiftId: 'sh-1' }) }
    );

    expect(withCountResp.status).toBe(409);
    const withCountJson = await withCountResp.json();
    expect(withCountJson.errorCode).toBe('CAL_017');
    expect(withCountJson.message).toContain('3 lịch hẹn đã xác nhận');
    expect(withCountJson.message).toContain('Điểm phục vụ');
    expect(withCountJson.message).not.toContain('CAL_017');
    expect(withCountJson.message).not.toContain('undefined');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CAL_017',
          message: 'Shift has booked slots',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const withoutCountResp = await PUT_CANCEL(
      new Request('http://localhost:3000/api/tenant/calendar/shifts/sh-1/cancel', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ shiftId: 'sh-1' }) }
    );

    expect(withoutCountResp.status).toBe(409);
    const withoutCountJson = await withoutCountResp.json();
    expect(withoutCountJson.errorCode).toBe('CAL_017');
    expect(withoutCountJson.message).toContain('vẫn còn lịch hẹn đã xác nhận');
    expect(withoutCountJson.message).toContain('Điểm phục vụ');
    expect(withoutCountJson.message).not.toContain('CAL_017');
    expect(withoutCountJson.message).not.toContain('undefined');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CAL_017',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const missingMsgResp = await PUT_CANCEL(
      new Request('http://localhost:3000/api/tenant/calendar/shifts/sh-1/cancel', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ shiftId: 'sh-1' }) }
    );

    expect(missingMsgResp.status).toBe(409);
    const missingMsgJson = await missingMsgResp.json();
    expect(missingMsgJson.errorCode).toBe('CAL_017');
    expect(missingMsgJson.message).toContain('vẫn còn lịch hẹn đã xác nhận');
    expect(missingMsgJson.message).not.toContain('undefined');
  });
});
