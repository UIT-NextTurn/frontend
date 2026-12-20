/**
 * @jest-environment node
 */

import { PUT } from './route';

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

const currentTemplates = [
  {
    id: null,
    templateCode: 'APT_CONFIRMATION',
    templateName: 'Xác nhận lịch hẹn',
    channel: 'EMAIL',
    subjectTemplate: 'Xác nhận lịch hẹn',
    bodyTemplate: 'Nội dung xác nhận',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'APT_REMINDER_24H',
    templateName: 'Nhắc lịch hẹn 24 giờ',
    channel: 'EMAIL',
    subjectTemplate: 'Nhắc lịch hẹn',
    bodyTemplate: 'Xin chào {{customer_name}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'TICKET_CALLED_ALERT',
    templateName: 'Thông báo gọi số',
    channel: 'PUSH',
    subjectTemplate: null,
    bodyTemplate: 'Mời {{customer_name}} đến {{counter_label}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'FEEDBACK_SURVEY',
    templateName: 'Khảo sát đánh giá trải nghiệm',
    channel: 'EMAIL',
    subjectTemplate: 'Đánh giá trải nghiệm',
    bodyTemplate: 'Vui lòng đánh giá tại {{feedback_url}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
];

function buildPutRequest(body: unknown) {
  return new Request('http://localhost:3000/api/tenant/notifications/templates/APT_REMINDER_24H', {
    method: 'PUT',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

function templatesEnvelope() {
  return new Response(JSON.stringify({ success: true, data: currentTemplates }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('PUT /api/tenant/notifications/templates/[templateCode] BFF route', () => {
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

  it('rejects unauthenticated and cross-origin requests', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const unauth = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(unauth.status).toBe(401);

    stubTenantAdmin();
    const crossOrigin = await PUT(
      new Request('http://localhost:3000/api/tenant/notifications/templates/APT_REMINDER_24H', {
        method: 'PUT',
        headers: { origin: 'http://evil.example', 'content-type': 'application/json' },
        body: JSON.stringify({ templateName: 'A', bodyTemplate: 'B' }),
      }),
      { params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }) }
    );
    expect(crossOrigin.status).toBe(403);
  });

  it('validates allowed template codes and rejects edits to read-only APT_CONFIRMATION without calling upstream', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const invalid = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'NOT_A_TEMPLATE' }),
    });
    expect(invalid.status).toBe(400);
    const invalidBody = await invalid.json();
    expect(invalidBody.message).toContain('Mã mẫu thông báo không hợp lệ');

    const readOnly = await PUT(
      new Request('http://localhost:3000/api/tenant/notifications/templates/APT_CONFIRMATION', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ templateName: 'A', bodyTemplate: 'B' }),
      }),
      { params: Promise.resolve({ templateCode: 'APT_CONFIRMATION' }) }
    );
    expect(readOnly.status).toBe(400);
    const readOnlyBody = await readOnly.json();
    expect(readOnlyBody.message).toContain('không thể chỉnh sửa');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('validates the body and returns field errors without calling upstream', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await PUT(buildPutRequest({ templateName: ' ', bodyTemplate: '' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.errorCode).toBe('SYS_002');
    expect(body.data.templateName).toBeTruthy();
    expect(body.data.bodyTemplate).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('preserves the stored channel, forces isActive true, and forwards editable fields', async () => {
    const updated = {
      id: 'tpl-24h',
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch mới',
      channel: 'EMAIL',
      subjectTemplate: 'Tiêu đề mới',
      bodyTemplate: 'Xin chào {{customer_name}}',
      isActive: true,
      customized: true,
      updatedAt: '2026-12-06T04:56:46',
    };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(templatesEnvelope())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: updated }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    const response = await PUT(
      buildPutRequest({
        templateName: '  Nhắc lịch mới  ',
        channel: 'SMS',
        subjectTemplate: '  Tiêu đề mới  ',
        bodyTemplate: 'Xin chào {{customer_name}}',
        isActive: false,
      }),
      { params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }) }
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ success: true, data: updated });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const [getUrl, getInit] = fetchSpy.mock.calls[0];
    expect(String(getUrl)).toBe('http://backend.local:8080/api/v1/notifications/templates');
    expect(getInit?.method).toBe('GET');

    const [putUrl, putInit] = fetchSpy.mock.calls[1];
    expect(String(putUrl)).toBe(
      'http://backend.local:8080/api/v1/notifications/templates/APT_REMINDER_24H'
    );
    expect(putInit?.method).toBe('PUT');
    expect(JSON.parse(String(putInit?.body))).toEqual({
      templateName: 'Nhắc lịch mới',
      channel: 'EMAIL',
      subjectTemplate: 'Tiêu đề mới',
      bodyTemplate: 'Xin chào {{customer_name}}',
      isActive: true,
    });
  });

  it('nulls subjectTemplate for alert templates and encodes the path code', async () => {
    const updated = {
      id: null,
      templateCode: 'TICKET_CALLED_ALERT',
      templateName: 'Thông báo gọi số',
      channel: 'PUSH',
      subjectTemplate: null,
      bodyTemplate: 'Mời {{customer_name}} đến {{counter_label}}',
      isActive: true,
      customized: true,
      updatedAt: '2026-12-06T04:56:46',
    };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(templatesEnvelope())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: updated }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    const response = await PUT(
      new Request('http://localhost:3000/api/tenant/notifications/templates/TICKET_CALLED_ALERT', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          templateName: 'Thông báo gọi số',
          channel: 'EMAIL',
          subjectTemplate: 'Bị bỏ qua',
          bodyTemplate: 'Mời {{customer_name}} đến {{counter_label}}',
          isActive: false,
        }),
      }),
      { params: Promise.resolve({ templateCode: 'TICKET_CALLED_ALERT' }) }
    );

    expect(response.status).toBe(200);
    const putBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(putBody.channel).toBe('PUSH');
    expect(putBody.subjectTemplate).toBeNull();
    expect(putBody.isActive).toBe(true);
  });

  it('returns 404 when the template is missing from the current list and 502 for malformed list payloads', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const missing = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(missing.status).toBe(404);
    const missingBody = await missing.json();
    expect(missingBody.message).toContain('Không tìm thấy mẫu thông báo');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [{ broken: true }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    const malformed = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(malformed.status).toBe(502);
  });

  it('maps upstream errors and malformed updated payloads to clean Vietnamese copy', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'NOTIF_006', message: 'Raw backend error' }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );

    const upstreamFailure = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(upstreamFailure.status).toBe(400);
    const failureBody = await upstreamFailure.json();
    expect(failureBody.message).not.toMatch(/NOTIF_\d+|Raw backend error/);
    expect(failureBody.message.length).toBeGreaterThan(0);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(templatesEnvelope())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { broken: true } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    const malformedUpdate = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(malformedUpdate.status).toBe(502);
    const malformedBody = await malformedUpdate.json();
    expect(malformedBody.message).toContain('Không thể đọc thông tin mẫu thông báo vừa cập nhật');
  });

  it('maps a template-list lookup failure before PUT to the upstream error', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'SYS_005', message: 'Internal error' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        )
      );

    const response = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(body.message).not.toMatch(/SYS_\d+/);
  });

  it('maps an upstream PUT failure after loading templates to a clean Vietnamese error', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(templatesEnvelope())
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: false, errorCode: 'NOTIF_006', message: 'Raw error' }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      );

    const response = await PUT(buildPutRequest({ templateName: 'A', bodyTemplate: 'B' }), {
      params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }),
    });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.message).not.toMatch(/NOTIF_\d+|Raw error/);
    expect(body.message.length).toBeGreaterThan(0);
  });

  it('submits a null subject when a subject-bearing template leaves it blank', async () => {
    const updated = {
      id: 'tpl-24h',
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch mới',
      channel: 'EMAIL',
      subjectTemplate: null,
      bodyTemplate: 'Nội dung',
      isActive: true,
      customized: true,
      updatedAt: '2026-12-06T04:56:46',
    };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(templatesEnvelope())
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: updated }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

    const response = await PUT(
      buildPutRequest({ templateName: 'Nhắc lịch mới', bodyTemplate: 'Nội dung' }),
      { params: Promise.resolve({ templateCode: 'APT_REMINDER_24H' }) }
    );
    expect(response.status).toBe(200);
    const putBody = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body)) as Record<string, unknown>;
    expect(putBody.subjectTemplate).toBeNull();
  });
});
