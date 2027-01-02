/**
 * @jest-environment node
 */

import { resetTenantTimeZoneCache } from '@/lib/bff/tenant-timezone';

import { GET as getReceptionPoints } from './reception-points/route';
import { GET as getReceptionQr } from './reception-points/[id]/qr/route';
import { POST as postIntakeAppointment } from './intake/appointment/route';
import { POST as postIntakeWalkIn } from './intake/walk-in/route';
import { GET as getAppointments } from './appointments/route';
import { POST as postAppointmentCancel } from './appointments/[id]/cancel/route';
import { PUT as putAppointmentReschedule } from './appointments/[id]/reschedule/route';
import { PATCH as patchAppointmentProvider } from './appointments/[id]/provider/route';
import { POST as postIntakeImmediateIntake } from './intake/immediate-intake/route';

const mockCookieGet = jest.fn();
const BACKEND_ORIGIN = 'http://backend.local:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

interface StubSession {
  userId: string;
  email: string;
  fullName: string;
  primaryRole: 'SUPERADMIN' | 'TENANT_ADMIN' | 'COUNTER_STAFF';
  roles: string[];
  tenantCode: string | null;
}

function stubSession(overrides: Partial<StubSession> = {}): StubSession {
  const session: StubSession = {
    userId: 'cs-1',
    email: 'counter@pk-alpha.vn',
    fullName: 'Lê Minh',
    primaryRole: 'COUNTER_STAFF',
    roles: ['COUNTER_STAFF'],
    tenantCode: 'pk-alpha',
    ...overrides,
  };

  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'counter-jwt' };
    }
    if (name === 'nt_session_meta') {
      return { name, value: JSON.stringify(session) };
    }
    return undefined;
  });

  return session;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function backendOk(data: unknown) {
  return jsonResponse({ success: true, data });
}

function backendError(errorCode: string, message: string, status = 400, data?: unknown) {
  return jsonResponse(
    {
      success: false,
      errorCode,
      message,
      ...(data !== undefined ? { data } : {}),
    },
    status
  );
}

function mutationRequest(path: string, method: 'POST' | 'PUT' | 'PATCH', body?: unknown): Request {
  return new Request(`${LOCAL_ORIGIN}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      Origin: LOCAL_ORIGIN,
    },
    ...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

function headersOf(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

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
};

const scopedPoint = {
  ...point,
  serviceId: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
};

function makeQr(overrides: Record<string, unknown> = {}) {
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
    qrToken: 'fresh-token-1',
    checkInUrl: '/check-in?tenantCode=pk-alpha&token=fresh-token-1',
    rotationSeconds: 60,
    remainingSeconds: 42,
    ...overrides,
  };
}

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

describe('/api/counter intake, Reception Point, and Appointment BFF routes', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = BACKEND_ORIGIN;
    resetTenantTimeZoneCache();
    stubSession();
  });

  afterEach(() => {
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
    resetTenantTimeZoneCache();
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  describe('session and CSRF enforcement', () => {
    const endpointInvocations: Array<{ name: string; invoke: () => Promise<Response> }> = [
      {
        name: 'reception-points',
        invoke: () =>
          getReceptionPoints(new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`)),
      },
      {
        name: 'reception-point-qr',
        invoke: () =>
          getReceptionQr(new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/rp-1/qr`), {
            params: Promise.resolve({ id: 'rp-1' }),
          }),
      },
      {
        name: 'intake/appointment',
        invoke: () =>
          postIntakeAppointment(
            mutationRequest('/api/counter/intake/appointment', 'POST', {
              receptionPointId: 'rp-1',
              appointmentId: 'APT-1',
            })
          ),
      },
      {
        name: 'intake/walk-in',
        invoke: () =>
          postIntakeWalkIn(
            mutationRequest('/api/counter/intake/walk-in', 'POST', {
              receptionPointId: 'rp-1',
              serviceId: 'svc-1',
              customerPhone: '0901234567',
            })
          ),
      },
      {
        name: 'appointments',
        invoke: () => getAppointments(new Request(`${LOCAL_ORIGIN}/api/counter/appointments`)),
      },
      {
        name: 'appointment-cancel',
        invoke: () =>
          postAppointmentCancel(
            mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
              cancellationReason: 'Bận',
            }),
            { params: Promise.resolve({ id: 'apt-1' }) }
          ),
      },
      {
        name: 'appointment-reschedule',
        invoke: () =>
          putAppointmentReschedule(
            mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
              newSlotId: 'slot-2',
            }),
            { params: Promise.resolve({ id: 'apt-1' }) }
          ),
      },
      {
        name: 'appointment-provider',
        invoke: () =>
          patchAppointmentProvider(
            mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
              providerId: 'sp-1',
            }),
            { params: Promise.resolve({ id: 'apt-1' }) }
          ),
      },
      {
        name: 'intake/immediate-intake',
        invoke: () =>
          postIntakeImmediateIntake(
            mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
              appointmentId: 'APT-1',
            })
          ),
      },
    ];

    it.each(endpointInvocations)(
      'rejects unauthenticated $name requests with 401 before upstream',
      async ({ invoke }) => {
        mockCookieGet.mockReturnValue(undefined);
        const fetchSpy = jest.spyOn(global, 'fetch');

        const response = await invoke();

        expect(response.status).toBe(401);
        expect(fetchSpy).not.toHaveBeenCalled();
        await expect(response.json()).resolves.toMatchObject({
          success: false,
          errorCode: 'SYS_008',
        });
      }
    );

    it.each(endpointInvocations)(
      'rejects disallowed roles on $name with 403 before upstream',
      async ({ invoke }) => {
        stubSession({ primaryRole: 'SUPERADMIN', roles: ['SUPERADMIN'], tenantCode: null });
        const fetchSpy = jest.spyOn(global, 'fetch');

        const response = await invoke();

        expect(response.status).toBe(403);
        expect(fetchSpy).not.toHaveBeenCalled();
        await expect(response.json()).resolves.toMatchObject({
          success: false,
          errorCode: 'SYS_009',
        });
      }
    );

    it('accepts TENANT_ADMIN on intake routes and rejects mutations without same-origin Origin', async () => {
      stubSession({
        userId: 'ta-1',
        primaryRole: 'TENANT_ADMIN',
        roles: ['TENANT_ADMIN'],
      });
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendOk(ticket));

      const okResponse = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(okResponse.status).toBe(200);

      const noOrigin = mutationRequest('/api/counter/intake/walk-in', 'POST', {
        receptionPointId: 'rp-1',
        serviceId: 'svc-1',
        customerPhone: '0901234567',
      });
      noOrigin.headers.delete('origin');
      const rejected = await postIntakeWalkIn(noOrigin);
      expect(rejected.status).toBe(403);
    });
  });

  describe('GET /api/counter/reception-points', () => {
    it('lists Reception Points with server-derived auth and tenant headers', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk([point, scopedPoint]));

      const response = await getReceptionPoints(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`, {
          headers: { 'X-Tenant-Code': 'attacker-tenant' },
        })
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/check-in/reception-points`);
      expect(init?.method).toBe('GET');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: [
          { id: 'rp-1', pointName: 'Sảnh chính', locationLabel: 'Tầng 1' },
          { id: 'rp-1', serviceId: 'svc-1' },
        ],
      });
    });

    it('returns 502 on malformed payloads and maps upstream, config, and network failures', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk([{ id: '', pointCode: 'X' }]));
      let response = await getReceptionPoints(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`)
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendError('SYS_006', 'Raw Spring chuyên viên parameter error', 400)
        );
      response = await getReceptionPoints(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`)
      );
      expect(response.status).toBe(400);
      const body = (await response.json()) as { message: string };
      expect(body.message).not.toContain('SYS_006');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');

      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
      response = await getReceptionPoints(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`)
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });

      process.env.NEXTTURN_BACKEND_URL = '';
      response = await getReceptionPoints(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points`)
      );
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });
    });
  });

  describe('GET /api/counter/reception-points/[id]/qr', () => {
    it('returns the fresh QR payload with absolute tenant-scoped checkInUrl', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk(makeQr()));

      const response = await getReceptionQr(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/rp%201/qr`, {
          headers: {
            'x-forwarded-host': 'counter.nextturn.vn',
            'x-forwarded-proto': 'https',
          },
        }),
        { params: Promise.resolve({ id: ' rp 1 ' }) }
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/check-in/reception-points/rp%201/qr`
      );
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: {
          qrToken: 'fresh-token-1',
          checkInUrl: 'https://counter.nextturn.vn/pk-alpha/check-in?token=fresh-token-1',
        },
      });
    });

    it('falls back to qrToken when the relative checkInUrl omits token', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendOk(
            makeQr({ checkInUrl: '/check-in?tenantCode=pk-alpha', qrToken: 'fallback-tok' })
          )
        );

      const response = await getReceptionQr(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/rp-1/qr`),
        { params: Promise.resolve({ id: 'rp-1' }) }
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        data: {
          checkInUrl: 'http://localhost:3000/pk-alpha/check-in?token=fallback-tok',
        },
      });
    });

    it('rejects blank ids, malformed payloads, and maps CHECKIN_003 and infrastructure failures', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      let response = await getReceptionQr(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/%20/qr`),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ receptionPointId: 'rp-1' }));
      response = await getReceptionQr(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/rp-1/qr`),
        { params: Promise.resolve({ id: 'rp-1' }) }
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendError('CHECKIN_003', 'Point inactive', 400));
      response = await getReceptionQr(
        new Request(`${LOCAL_ORIGIN}/api/counter/reception-points/rp-1/qr`),
        { params: Promise.resolve({ id: 'rp-1' }) }
      );
      expect(response.status).toBe(400);
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('CHECKIN_003');
      expect(body.message).toContain('tạm ngưng');
      expect(body.message).not.toContain('CHECKIN_003');
    });
  });

  describe('POST /api/counter/intake/appointment', () => {
    it('rejects malformed JSON, blank receptionPointId, and missing appointment credentials before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', '{not-json')
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_002' });

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', [])
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: '   ',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: '   ',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { appointmentId: expect.any(String) },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('fetches the fresh rotating qrToken server-side, injects receptionQrToken, and returns the ticket', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendOk(ticket));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: ' rp-1 ',
          appointmentId: ' APT-20261220-0001 ',
          receptionQrToken: 'client-forged-token',
        })
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/check-in/reception-points/rp-1/qr`
      );
      expect(fetchSpy.mock.calls[1]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/public/check-in/appointment`
      );

      const [postUrl, postInit] = fetchSpy.mock.calls[1] ?? [];
      expect(postUrl).toBe(`${BACKEND_ORIGIN}/api/v1/public/check-in/appointment`);
      expect(postInit?.method).toBe('POST');
      expect(headersOf(postInit).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(postInit).get('x-tenant-code')).toBe('pk-alpha');
      expect(JSON.parse(String(postInit?.body))).toEqual({
        appointmentId: 'APT-20261220-0001',
        receptionQrToken: 'fresh-token-1',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { ticketCode: 'A-001', receptionPointId: 'rp-1' },
      });
    });

    it('forwards qrToken when the clerk scans an Appointment QR credential', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendOk(ticket));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          qrToken: 'appointment.qr.token',
        })
      );

      expect(response.status).toBe(200);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        qrToken: 'appointment.qr.token',
        receptionQrToken: 'fresh-token-1',
      });
    });

    it('transparently refreshes the Reception QR token once on CHECKIN_005 and retries the issuance', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'token-1' })))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'QR expired', 400))
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'token-2' })))
        .mockResolvedValueOnce(backendOk(ticket));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-20261220-0001',
        })
      );

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(4);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toMatchObject({
        receptionQrToken: 'token-1',
      });
      expect(JSON.parse(String(fetchSpy.mock.calls[3]?.[1]?.body))).toMatchObject({
        receptionQrToken: 'token-2',
      });
    });

    it('returns plain CHECKIN_005 recovery when the transparent retry still expires', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'token-1' })))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'QR expired', 400))
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'token-2' })))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'QR expired', 400));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-20261220-0001',
        })
      );

      expect(response.status).toBe(400);
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('CHECKIN_005');
      expect(body.message).toContain('hết hạn');
      expect(body.message).not.toContain('CHECKIN_005');
    });

    it('returns the QR refresh failure if the retry refresh cannot reach the backend', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'QR expired', 400))
        .mockRejectedValueOnce(new Error('offline'));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-20261220-0001',
        })
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });

    it('maps TICKET_012 and TICKET_013 with slot metadata and plain Vietnamese copy', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendError('TICKET_012', 'Too early TICKET_012', 400, {
            currentDateTime: '2026-12-28T09:30:00Z',
            earliestCheckInAt: '2026-12-28T09:45:00Z',
            latestCheckInAt: '2026-12-28T10:10:00Z',
            slotStartAt: '2026-12-28T10:00:00Z',
            slotStart: '2026-12-28T10:00:00Z',
            serviceId: 'svc-1',
          })
        );

      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
          clientTimestamp: '2026-12-28T16:30:00+07:00',
        })
      );
      expect(response.status).toBe(400);
      let body = (await response.json()) as {
        errorCode: string;
        message: string;
        meta: Record<string, unknown>;
      };
      expect(body.errorCode).toBe('TICKET_012');
      expect(body.message).toContain('15 phút');
      expect(body.message).not.toContain('TICKET_012');
      expect(body.meta).toEqual({
        currentDateTime: '2026-12-28T09:30:00Z',
        earliestCheckInAt: '2026-12-28T09:45:00Z',
        latestCheckInAt: '2026-12-28T10:10:00Z',
        slotStartAt: '2026-12-28T10:00:00Z',
        slotStart: '2026-12-28T10:00:00Z',
        serviceId: 'svc-1',
      });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendError('TICKET_013', 'Late TICKET_013', 400, {
            currentDateTime: '2026-12-28T10:15:00Z',
            earliestCheckInAt: '2026-12-28T09:45:00Z',
            latestCheckInAt: '2026-12-28T10:10:00Z',
            slotStartAt: '2026-12-28T10:00:00Z',
            serviceId: 'svc-2',
          })
        );

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      body = (await response.json()) as typeof body;
      expect(body.errorCode).toBe('TICKET_013');
      expect(body.message).toContain('vãng lai');
      expect(body.meta).toEqual({
        currentDateTime: '2026-12-28T10:15:00Z',
        earliestCheckInAt: '2026-12-28T09:45:00Z',
        latestCheckInAt: '2026-12-28T10:10:00Z',
        slotStartAt: '2026-12-28T10:00:00Z',
        slotStart: '2026-12-28T10:00:00Z',
        serviceId: 'svc-2',
      });
    });

    it('defaults missing TICKET_012 and TICKET_013 metadata to null', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('TICKET_012', 'Too early', 400));
      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      let body = (await response.json()) as { meta: Record<string, unknown> };
      expect(body.meta).toEqual({
        currentDateTime: null,
        earliestCheckInAt: null,
        latestCheckInAt: null,
        slotStartAt: null,
        slotStart: null,
        serviceId: null,
      });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('TICKET_013', 'Late', 400));
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      body = (await response.json()) as typeof body;
      expect(body.meta).toEqual({
        currentDateTime: null,
        earliestCheckInAt: null,
        latestCheckInAt: null,
        slotStartAt: null,
        slotStart: null,
        serviceId: null,
      });
    });

    it('maps catalogued APPT_001, APPT_013, and SERVICE_MISMATCH_WITH_RECEPTION appointment rule errors to plain Vietnamese copy', async () => {
      for (const testCase of [
        { code: 'APPT_001', status: 404, fragment: 'Không tìm thấy lịch hẹn' },
        { code: 'APPT_013', status: 400, fragment: 'không ở trạng thái cho phép check-in' },
        {
          code: 'SERVICE_MISMATCH_WITH_RECEPTION',
          status: 400,
          fragment: 'không khớp với Điểm tiếp đón',
        },
      ]) {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(backendOk(makeQr()))
          .mockResolvedValueOnce(
            backendError(testCase.code, `Raw backend message ${testCase.code}`, testCase.status)
          );

        const response = await postIntakeAppointment(
          mutationRequest('/api/counter/intake/appointment', 'POST', {
            receptionPointId: 'rp-1',
            appointmentId: 'APT-1',
          })
        );

        expect(response.status).toBe(testCase.status);
        const body = (await response.json()) as { errorCode: string; message: string };
        expect(body.errorCode).toBe(testCase.code);
        expect(body.message).toContain(testCase.fragment);
        expect(body.message).not.toContain(testCase.code);
      }
    });

    it('preserves sanitized check-in rule messages and slot metadata for uncatalogued HTTP 400 and 409 responses', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendError(
            'CHECKIN_009',
            'Lịch hẹn chỉ được check-in tại quầy chuyên viên trong khung giờ hẹn CHECKIN_009.',
            400,
            {
              slotStart: '09:30:00',
              earliestCheckInAt: '09:15:00',
              serviceId: 'svc-3',
            }
          )
        );

      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      let body = (await response.json()) as {
        errorCode: string;
        message: string;
        meta?: Record<string, unknown>;
      };
      expect(body.errorCode).toBe('CHECKIN_009');
      expect(body.message).toBe(
        'Lịch hẹn chỉ được check-in tại quầy Điểm phục vụ trong khung giờ hẹn.'
      );
      expect(body.message).not.toContain('CHECKIN_009');
      expect(body.message).not.toMatch(/chuyên viên/i);
      expect(body.meta).toEqual({
        slotStart: '09:30:00',
        earliestCheckInAt: '09:15:00',
        serviceId: 'svc-3',
      });

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendError('APPT_020', 'Lịch hẹn này đã được check-in trước đó APPT_020.', 409)
        );

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as typeof body;
      expect(body.errorCode).toBe('APPT_020');
      expect(body.message).toBe('Lịch hẹn này đã được check-in trước đó.');
      expect(body.message).not.toContain('APPT_020');
      expect(body.meta).toBeUndefined();
    });

    it('falls back to safe status copy when uncatalogued HTTP 400 or 409 appointment messages are blank or raw codes only', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('CHECKIN_099', '   CHECKIN_099   ', 400));

      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('CHECKIN_099');
      expect(body.message).toBe(
        'Yêu cầu không hợp lệ. Vui lòng kiểm tra lại thông tin và thử lại.'
      );

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('APPT_099', '   ', 409));

      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as typeof body;
      expect(body.errorCode).toBe('APPT_099');
      expect(body.message).toBe(
        'Dữ liệu đã thay đổi hoặc thao tác không thể thực hiện lúc này. Vui lòng làm mới và thử lại.'
      );
    });

    it('maps a bare upstream failure without an error envelope', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(jsonResponse({ unexpected: true }, 500));

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );

      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });

    it('maps CHECKIN_003, guards blank QR tokens, and handles malformed QR/ticket responses', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendError('CHECKIN_003', 'Inactive point', 400));
      let response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('CHECKIN_003');
      expect(body.message).toContain('tạm ngưng');

      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: '   ' })));
      fetchSpy.mockClear();
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ receptionPointId: 'rp-1' }));
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ data: makeQr() }, 200));
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ qrToken: 'token-only' }));
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(502);

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendOk({ id: 't-1', status: 'WAITING' }));
      response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(502);
    });

    it('logs reception_point_missing telemetry without blocking the issued ticket response', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendOk({ ...ticket, receptionPointId: null, receptionPointName: null })
        );

      const response = await postIntakeAppointment(
        mutationRequest('/api/counter/intake/appointment', 'POST', {
          receptionPointId: 'rp-1',
          appointmentId: 'APT-1',
        })
      );

      expect(response.status).toBe(200);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const telemetry = JSON.parse(String(warnSpy.mock.calls[0]?.[0])) as {
        event: string;
        path: string;
        tenantCode: string;
        ticketCode: string;
        missingFields: string[];
      };
      expect(telemetry).toMatchObject({
        event: 'reception_point_missing',
        path: 'POST /api/v1/public/check-in/appointment',
        tenantCode: 'pk-alpha',
        ticketCode: 'A-001',
        missingFields: ['receptionPointId', 'receptionPointName'],
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { ticketCode: 'A-001', receptionPointId: null },
      });
    });
  });

  describe('POST /api/counter/intake/walk-in', () => {
    it('rejects malformed JSON, blank receptionPointId, invalid phones, and the placeholder before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      let response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', '{not-json')
      );
      expect(response.status).toBe(400);

      response = await postIntakeWalkIn(mutationRequest('/api/counter/intake/walk-in', 'POST', []));
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: '',
          serviceId: 'svc-1',
          customerPhone: '0901234567',
        })
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        message: 'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.',
      });

      for (const customerPhone of ['12345', '0000000000', '09012345678']) {
        response = await postIntakeWalkIn(
          mutationRequest('/api/counter/intake/walk-in', 'POST', {
            receptionPointId: 'rp-1',
            serviceId: 'svc-1',
            customerPhone,
          })
        );
        expect(response.status).toBe(400);
        await expect(response.json()).resolves.toMatchObject({
          errorCode: 'SYS_002',
          data: { customerPhone: expect.any(String) },
        });
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('issues a Walk-in ticket with server-injected qrToken and optional customer name', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(backendOk({ ...ticket, customerType: 'WALK_IN' }));

      const response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          serviceId: 'svc-1',
          customerPhone: ' 0901234567 ',
          customerName: ' Nguyễn Văn A ',
          receptionQrToken: 'client-forged',
        })
      );

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[1]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/public/check-in/walk-in`);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        customerName: 'Nguyễn Văn A',
        receptionQrToken: 'fresh-token-1',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { ticketCode: 'A-001', customerType: 'WALK_IN' },
      });
    });

    it('uses the Reception Point scoped Service and blocks mismatched or missing Service', async () => {
      let fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ serviceId: 'svc-1' })))
        .mockResolvedValueOnce(backendOk(ticket));

      let response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          customerPhone: '0901234567',
        })
      );
      expect(response.status).toBe(200);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        receptionQrToken: 'fresh-token-1',
      });

      fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ serviceId: 'svc-1' })));
      fetchSpy.mockClear();
      response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          serviceId: 'svc-2',
          customerPhone: '0901234567',
        })
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const mismatchBody = (await response.json()) as {
        errorCode: string;
        message: string;
        data: Record<string, string>;
      };
      expect(mismatchBody.errorCode).toBe('SERVICE_MISMATCH_WITH_RECEPTION');
      expect(mismatchBody.message).toContain('không khớp');
      expect(mismatchBody.message).not.toContain('SERVICE_MISMATCH_WITH_RECEPTION');
      expect(mismatchBody.data.serviceId).not.toContain('SERVICE_MISMATCH_WITH_RECEPTION');

      fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ serviceId: null })));
      fetchSpy.mockClear();
      response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          customerPhone: '0901234567',
        })
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      await expect(response.json()).resolves.toMatchObject({
        errorCode: 'SYS_002',
        data: { serviceId: 'Vui lòng chọn dịch vụ.' },
      });
    });

    it('returns the retry payload mismatch when the refreshed QR is scoped to another Service', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ serviceId: 'svc-1' })))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'QR expired', 400))
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'token-2', serviceId: 'svc-2' })));

      const response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          serviceId: 'svc-1',
          customerPhone: '0901234567',
        })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      await expect(response.json()).resolves.toMatchObject({
        errorCode: 'SERVICE_MISMATCH_WITH_RECEPTION',
      });
    });

    it('maps TICKET_011, TICKET_015, CHECKIN_003, and SYS_002 field errors with plain copy', async () => {
      const cases: Array<{
        code: string;
        upstreamStatus: number;
        expectedStatus: number;
        fragment: string;
      }> = [
        {
          code: 'TICKET_011',
          upstreamStatus: 400,
          expectedStatus: 400,
          fragment: 'chưa thể lấy số',
        },
        {
          code: 'TICKET_015',
          upstreamStatus: 409,
          expectedStatus: 409,
          fragment: 'đang hoạt động',
        },
        { code: 'CHECKIN_003', upstreamStatus: 400, expectedStatus: 400, fragment: 'tạm ngưng' },
      ];

      for (const testCase of cases) {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(backendOk(makeQr()))
          .mockResolvedValueOnce(
            backendError(testCase.code, `Raw ${testCase.code}`, testCase.upstreamStatus)
          );
        const response = await postIntakeWalkIn(
          mutationRequest('/api/counter/intake/walk-in', 'POST', {
            receptionPointId: 'rp-1',
            serviceId: 'svc-1',
            customerPhone: '0901234567',
          })
        );
        expect(response.status).toBe(testCase.expectedStatus);
        const body = (await response.json()) as { errorCode: string; message: string };
        expect(body.errorCode).toBe(testCase.code);
        expect(body.message).toContain(testCase.fragment);
        expect(body.message).not.toContain(testCase.code);
      }

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendError('SYS_002', 'Validation failed', 400, {
            customerPhone: 'Chuyên viên nhập sai số điện thoại',
          })
        );
      const fieldResponse = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          serviceId: 'svc-1',
          customerPhone: '0901234567',
        })
      );
      expect(fieldResponse.status).toBe(400);
      const fieldBody = (await fieldResponse.json()) as {
        message: string;
        data: Record<string, string>;
      };
      expect(fieldBody.message).not.toContain('SYS_002');
      expect(fieldBody.data.customerPhone.toLowerCase()).toContain('điểm phục vụ');
      expect(fieldBody.data.customerPhone.toLowerCase()).not.toContain('chuyên viên');
    });

    it('logs reception_point_missing telemetry for Walk-in tickets without blocking', async () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr()))
        .mockResolvedValueOnce(
          backendOk({ ...ticket, receptionPointId: 'rp-1', receptionPointName: null })
        );

      const response = await postIntakeWalkIn(
        mutationRequest('/api/counter/intake/walk-in', 'POST', {
          receptionPointId: 'rp-1',
          serviceId: 'svc-1',
          customerPhone: '0901234567',
        })
      );

      expect(response.status).toBe(200);
      const telemetry = JSON.parse(String(warnSpy.mock.calls[0]?.[0])) as {
        path: string;
        missingFields: string[];
      };
      expect(telemetry.path).toBe('POST /api/v1/public/check-in/walk-in');
      expect(telemetry.missingFields).toEqual(['receptionPointName']);
    });
  });

  describe('GET /api/counter/appointments', () => {
    it('proxies facility Appointments with auth and tenant headers and returns tenantTimeZone', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/v1/public/calendar/settings')) {
          return backendOk({ timeZone: 'America/Los_Angeles' });
        }
        return backendOk([appointment]);
      });

      const response = await getAppointments(
        new Request(`${LOCAL_ORIGIN}/api/counter/appointments`)
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/appointments`);
      expect(headersOf(fetchSpy.mock.calls[0]?.[1]).get('authorization')).toBe(
        'Bearer counter-jwt'
      );
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: [{ appointmentCode: 'APT-20261220-0001', status: 'CONFIRMED' }],
        tenantTimeZone: 'America/Los_Angeles',
      });
    });

    it('falls back to UTC tenantTimeZone when calendar settings fails', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes('/api/v1/public/calendar/settings')) {
          throw new Error('settings offline');
        }
        return backendOk([appointment]);
      });

      const response = await getAppointments(
        new Request(`${LOCAL_ORIGIN}/api/counter/appointments`)
      );

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: [{ appointmentCode: 'APT-20261220-0001', status: 'CONFIRMED' }],
        tenantTimeZone: 'UTC',
      });
    });

    it('returns 502 on malformed Appointments and maps upstream failures', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        if (String(input).includes('/api/v1/public/calendar/settings')) {
          return backendOk({ timeZone: 'UTC' });
        }
        return backendOk([{ id: 'apt-1' }]);
      });
      let response = await getAppointments(new Request(`${LOCAL_ORIGIN}/api/counter/appointments`));
      expect(response.status).toBe(502);

      jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        if (String(input).includes('/api/v1/public/calendar/settings')) {
          return backendOk({ timeZone: 'UTC' });
        }
        return backendError('SYS_006', 'Raw parameter', 400);
      });
      response = await getAppointments(new Request(`${LOCAL_ORIGIN}/api/counter/appointments`));
      expect(response.status).toBe(400);
      const body = (await response.json()) as { message: string };
      expect(body.message).not.toContain('SYS_006');
    });
  });

  describe('POST /api/counter/appointments/[id]/cancel', () => {
    it('rejects blank appointment ids, malformed JSON, and overlong reasons before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      let response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/%20/cancel', 'POST', {
          cancellationReason: 'Bận',
        }),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(response.status).toBe(400);

      response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', '{not-json'),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);

      response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
          cancellationReason: 'x'.repeat(501),
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        errorCode: 'SYS_002',
        data: { cancellationReason: expect.any(String) },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('cancels through /api/v1/appointments/{id}/cancel with the staff bearer token and optional reason', async () => {
      const cancelled = { ...appointment, status: 'CANCELLED' };
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(cancelled))
        .mockResolvedValueOnce(backendOk(cancelled));

      let response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt%201/cancel', 'POST', {
          cancellationReason: ' Khách bận ',
          customerPhone: '0901234567',
        }),
        { params: Promise.resolve({ id: 'apt 1' }) }
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/appointments/apt%201/cancel`
      );
      expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe('POST');
      expect(headersOf(fetchSpy.mock.calls[0]?.[1]).get('authorization')).toBe(
        'Bearer counter-jwt'
      );
      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
        cancellationReason: 'Khách bận',
        customerPhone: '0901234567',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { status: 'CANCELLED' },
      });

      response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
          cancellationReason: '   ',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(200);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        cancellationReason: 'Hủy lịch hẹn tại quầy theo yêu cầu của khách hàng.',
      });
    });

    it('returns 502 on malformed responses and maps upstream errors without raw codes', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ id: 'apt-1' }));
      let response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
          cancellationReason: 'Bận',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(502);

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendError('APPT_007', 'Chuyên viên APPT_007 từ chối hủy', 400));
      response = await postAppointmentCancel(
        mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
          cancellationReason: 'Bận',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('APPT_007');
      expect(body.message).toContain('không thể thay đổi');
      expect(body.message).not.toContain('liên hệ trực tiếp cơ sở');
      expect(body.message).not.toContain('APPT_007');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
    });

    it.each([
      ['APPT_001', 404, 'làm mới danh sách lịch hẹn'],
      ['APPT_013', 400, 'không ở trạng thái cho phép thay đổi'],
    ] as const)(
      'maps cancel upstream %s to Counter Staff mutation copy',
      async (errorCode, status, expectedFragment) => {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(backendError(errorCode, `Raw ${errorCode} message`, status));

        const response = await postAppointmentCancel(
          mutationRequest('/api/counter/appointments/apt-1/cancel', 'POST', {
            cancellationReason: 'Khách yêu cầu hủy',
          }),
          { params: Promise.resolve({ id: 'apt-1' }) }
        );

        expect(response.status).toBe(status);
        expect(response.headers.get('cache-control')).toBe('no-store');
        const body = (await response.json()) as { errorCode: string; message: string };
        expect(body.errorCode).toBe(errorCode);
        expect(body.message).toContain(expectedFragment);
        expect(body.message).not.toContain(errorCode);
        expect(body.message).not.toContain('check-in');
        expect(body.message).not.toContain('mã lịch hẹn và số điện thoại');
      }
    );
  });

  describe('PUT /api/counter/appointments/[id]/reschedule', () => {
    it('rejects blank appointment ids, malformed JSON, and blank newSlotId before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      let response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/%20/reschedule', 'PUT', {
          newSlotId: 'slot-2',
        }),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(response.status).toBe(400);

      response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', '{not-json'),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);

      response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
          newSlotId: '   ',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        errorCode: 'SYS_002',
        data: { newSlotId: 'Vui lòng chọn khung giờ mới.' },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('reschedules through PUT /api/v1/appointments/{id}/reschedule with staff-privilege bypass', async () => {
      const rescheduled = { ...appointment, slotId: 'slot-2', slotStart: '10:00:00' };
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(rescheduled))
        .mockResolvedValueOnce(backendOk(rescheduled));

      let response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt%201/reschedule', 'PUT', {
          newSlotId: ' slot-2 ',
          holdingToken: ' hold-1 ',
          customerPhone: '0901234567',
        }),
        { params: Promise.resolve({ id: 'apt 1' }) }
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/appointments/apt%201/reschedule`
      );
      expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe('PUT');
      expect(headersOf(fetchSpy.mock.calls[0]?.[1]).get('authorization')).toBe(
        'Bearer counter-jwt'
      );
      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
        newSlotId: 'slot-2',
        holdingToken: 'hold-1',
        customerPhone: '0901234567',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { slotId: 'slot-2', slotStart: '10:00:00' },
      });

      response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
          newSlotId: 'slot-3',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(200);
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        newSlotId: 'slot-3',
      });
    });

    it.each([
      ['APPT_001', 404, 'làm mới danh sách lịch hẹn'],
      ['APPT_002', 409, 'chọn khung giờ trống khác'],
      ['APPT_003', 400, 'phạm vi mở lịch của cơ sở'],
      ['APPT_007', 400, 'không thể thay đổi'],
      ['APPT_013', 400, 'không ở trạng thái cho phép thay đổi'],
      ['CAL_013', 404, 'không còn khả dụng'],
      ['CAL_014', 409, 'chọn khung giờ trống khác'],
    ] as const)(
      'maps reschedule upstream %s to Counter Staff mutation copy',
      async (errorCode, status, expectedFragment) => {
        jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(backendError(errorCode, `Raw ${errorCode} message`, status));

        const response = await putAppointmentReschedule(
          mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
            newSlotId: 'slot-2',
          }),
          { params: Promise.resolve({ id: 'apt-1' }) }
        );

        expect(response.status).toBe(status);
        expect(response.headers.get('cache-control')).toBe('no-store');
        const body = (await response.json()) as { errorCode: string; message: string };
        expect(body.errorCode).toBe(errorCode);
        expect(body.message).toContain(expectedFragment);
        expect(body.message).not.toContain(errorCode);
        expect(body.message).not.toContain('liền kề bên dưới');
        expect(body.message).not.toContain('liên hệ trực tiếp cơ sở');
        expect(body.message).not.toContain('check-in');
      }
    );

    it('returns 502 on malformed responses and maps network failures', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ id: 'apt-1' }));
      let response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
          newSlotId: 'slot-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(502);

      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
      response = await putAppointmentReschedule(
        mutationRequest('/api/counter/appointments/apt-1/reschedule', 'PUT', {
          newSlotId: 'slot-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });
  });

  describe('PATCH /api/counter/appointments/[id]/provider', () => {
    it('forwards the consensual reassignment payload to the backend provider endpoint', async () => {
      const reassigned = { ...appointment, requestedProviderId: 'sp-2' };
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk(reassigned));

      const response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt%201/provider', 'PATCH', {
          providerId: ' sp-2 ',
          reason: ' Điểm phục vụ hiện tại đang bận ',
          expectedVersion: 3,
          unknownField: 'dropped',
        }),
        { params: Promise.resolve({ id: 'apt 1' }) }
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/appointments/apt%201/provider`);
      expect(init?.method).toBe('PATCH');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      expect(headersOf(init).get('content-type')).toBe('application/json');
      expect(JSON.parse(String(init?.body))).toEqual({
        providerId: 'sp-2',
        reason: 'Điểm phục vụ hiện tại đang bận',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { id: 'apt-1', requestedProviderId: 'sp-2' },
      });
    });

    it('forwards pooled auto-routing without an explicit Service Point', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...appointment, requestedProviderId: null }));

      const response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', { autoRoute: true }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );

      expect(response.status).toBe(200);
      const [, init] = fetchSpy.mock.calls[0] ?? [];
      expect(JSON.parse(String(init?.body))).toEqual({ autoRoute: true });
    });

    it('rejects ambiguous selections, blank ids, and malformed bodies before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const ambiguous = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
          providerId: 'sp-2',
          autoRoute: true,
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(ambiguous.status).toBe(400);
      await expect(ambiguous.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { providerId: 'Không thể vừa chọn Điểm phục vụ thay thế vừa bật Tự động cân bằng.' },
      });

      const missingSelection = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {}),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(missingSelection.status).toBe(400);

      const blankId = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/%20/provider', 'PATCH', { providerId: 'sp-2' }),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(blankId.status).toBe(400);

      const malformed = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', '{not-json'),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(malformed.status).toBe(400);

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects a cross-origin PATCH with 403 before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const request = mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
        providerId: 'sp-2',
      });
      request.headers.set('origin', 'https://attacker.example');

      const response = await patchAppointmentProvider(request, {
        params: Promise.resolve({ id: 'apt-1' }),
      });

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_009',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps APPT_013 and QUEUE_010 conflicts without leaking raw codes', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendError(
            'APPT_013',
            'Chỉ cuộc hẹn đang ở trạng thái Đã xác nhận (CONFIRMED) mới được phép thay đổi.',
            400
          )
        );

      let response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
          providerId: 'sp-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(400);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('APPT_013');
      expect(body.message).not.toContain('APPT_013');
      expect(body.message).toContain('không ở trạng thái cho phép thay đổi');

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendError(
            'QUEUE_010',
            'Chuyên viên được chọn hiện không khả dụng, không thuộc ca trực hoặc đang phục vụ khách khác.',
            409
          )
        );
      response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
          providerId: 'sp-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_010');
      expect(body.message.toLowerCase()).toContain('điểm phục vụ');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
      expect(body.message).not.toContain('QUEUE_010');
    });

    it('returns 502 on malformed responses and maps network failures', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ id: 'apt-1' }));
      let response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
          providerId: 'sp-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(502);

      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
      response = await patchAppointmentProvider(
        mutationRequest('/api/counter/appointments/apt-1/provider', 'PATCH', {
          providerId: 'sp-2',
        }),
        { params: Promise.resolve({ id: 'apt-1' }) }
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });
  });

  describe('POST /api/counter/intake/immediate-intake', () => {
    it('atomically checks in and admits the Appointment into SERVING with 201', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendOk({ ...ticket, status: 'SERVING', appointmentId: 'apt-1', providerId: 'sp-2' })
        );

      const response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: ' APT-20261220-0001 ',
          receptionQrToken: ' reception-token ',
          providerId: ' sp-2 ',
          reason: ' Khách đến đúng giờ ',
          counterLabel: ' Quầy 01 ',
          expectedVersion: 2,
          unknownField: 'dropped',
        })
      );

      expect(response.status).toBe(201);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/queue/immediate-intake`);
      expect(init?.method).toBe('POST');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      expect(JSON.parse(String(init?.body))).toEqual({
        appointmentId: 'APT-20261220-0001',
        receptionQrToken: 'reception-token',
        providerId: 'sp-2',
        reason: 'Khách đến đúng giờ',
        counterLabel: 'Quầy 01',
        expectedVersion: 2,
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { id: 't-1', status: 'SERVING', appointmentId: 'apt-1' },
      });
    });

    it('forwards pooled auto-routing for the arriving Appointment', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...ticket, status: 'SERVING' }));

      const response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          qrToken: 'qr-1',
          autoRoute: true,
        })
      );

      expect(response.status).toBe(201);
      const [, init] = fetchSpy.mock.calls[0] ?? [];
      expect(JSON.parse(String(init?.body))).toEqual({ qrToken: 'qr-1', autoRoute: true });
    });

    it('resolves receptionQrToken from receptionPointId and retries once on CHECKIN_005', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'qr-token-1' })))
        .mockResolvedValueOnce(backendError('CHECKIN_005', 'Expired QR token', 400))
        .mockResolvedValueOnce(backendOk(makeQr({ qrToken: 'qr-token-2' })))
        .mockResolvedValueOnce(
          backendOk({ ...ticket, status: 'SERVING', receptionPointId: 'rp-1' })
        );

      const response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'apt-1',
          receptionPointId: 'rp-1',
          providerId: 'sp-1',
        })
      );

      expect(response.status).toBe(201);
      expect(fetchSpy).toHaveBeenCalledTimes(4);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/check-in/reception-points/rp-1/qr`
      );
      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        appointmentId: 'apt-1',
        providerId: 'sp-1',
        receptionQrToken: 'qr-token-1',
      });
      expect(fetchSpy.mock.calls[2]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/check-in/reception-points/rp-1/qr`
      );
      expect(JSON.parse(String(fetchSpy.mock.calls[3]?.[1]?.body))).toEqual({
        appointmentId: 'apt-1',
        providerId: 'sp-1',
        receptionQrToken: 'qr-token-2',
      });
    });

    it('requires appointmentId or qrToken before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', { autoRoute: true })
      );

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { appointmentId: 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.' },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects a cross-origin intake request with 403 before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const request = mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
        appointmentId: 'APT-1',
      });
      request.headers.set('origin', 'https://attacker.example');

      const response = await postIntakeImmediateIntake(request);

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_009',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps check-in window and active-ticket conflicts with recovery metadata', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        backendError('TICKET_012', 'Too early for check-in', 400, {
          slotStartAt: '2026-12-20T09:00:00',
          earliestCheckInAt: '08:45:00',
        })
      );

      let response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(400);
      let body = (await response.json()) as {
        errorCode: string;
        message: string;
        meta?: { earliestCheckInAt?: string };
      };
      expect(body.errorCode).toBe('TICKET_012');
      expect(body.message).not.toContain('TICKET_012');
      expect(body.meta?.earliestCheckInAt).toBe('08:45:00');

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendError('QUEUE_006', 'Customer already holds an active ticket in this queue', 409)
        );
      response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as {
        errorCode: string;
        message: string;
        meta?: { earliestCheckInAt?: string };
      };
      expect(body.errorCode).toBe('QUEUE_006');
      expect(body.message).not.toContain('QUEUE_006');
      expect(body.message).toContain('phiếu thứ tự');
    });

    it('forwards counterStaffId overrides only for TENANT_ADMIN callers', async () => {
      stubSession({ userId: 'ta-1', primaryRole: 'TENANT_ADMIN', roles: ['TENANT_ADMIN'] });
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(backendOk({ ...ticket, status: 'SERVING' }));

      await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
          counterStaffId: 'staff-9',
        })
      );

      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
        appointmentId: 'APT-1',
        counterStaffId: 'staff-9',
      });

      stubSession();
      await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
          counterStaffId: 'staff-9',
        })
      );

      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        appointmentId: 'APT-1',
      });
    });

    it('returns 502 on malformed responses and maps network failures', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ id: 't-1' }));
      let response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(502);

      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
      response = await postIntakeImmediateIntake(
        mutationRequest('/api/counter/intake/immediate-intake', 'POST', {
          appointmentId: 'APT-1',
        })
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });
  });
});
