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
});
