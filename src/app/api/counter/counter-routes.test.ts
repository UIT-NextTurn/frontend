/**
 * @jest-environment node
 */

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { toTenantWorkDate } from '@/lib/bff/server-clock';
import { resetTenantTimeZoneCache } from '@/lib/bff/tenant-timezone';

import { GET as getSnapshot } from './snapshot/route';
import { GET as getServices } from './services/route';
import { POST as postCallNext } from './queue/call-next/route';
import { POST as postRecall } from './queue/tickets/[id]/recall/route';
import { POST as postServe } from './queue/tickets/[id]/serve/route';
import { POST as postComplete } from './queue/tickets/[id]/complete/route';
import { POST as postNoShow } from './queue/tickets/[id]/no-show/route';
import { PATCH as patchTicketProvider } from './queue/tickets/[id]/provider/route';
import { POST as postTicketImmediateIntake } from './queue/tickets/[id]/immediate-intake/route';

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

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function backendOk(data: unknown, headers: Record<string, string> = {}) {
  return jsonResponse({ success: true, data }, 200, headers);
}

function mutationRequest(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
  method: 'POST' | 'PATCH' = 'POST'
): Request {
  return new Request(`${LOCAL_ORIGIN}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      Origin: LOCAL_ORIGIN,
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function headersOf(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

const boardData = {
  workDate: '2026-12-20',
  serviceId: 'svc-1',
  waitingTickets: [],
  callingTickets: [],
  servingTickets: [],
  completedTickets: [],
  specialists: [],
};

const appointmentData = {
  id: 'apt-1',
  appointmentCode: 'APT-20261220-0001',
  serviceId: 'svc-1',
  workDate: '2026-12-20',
  requestedProviderId: 'staff-1',
  status: 'CONFIRMED',
};

const ticketData = {
  id: 't-1',
  ticketCode: 'A-001',
  status: 'CALLING',
  version: 2,
  recallCount: 1,
  serviceId: 'svc-1',
  counterLabel: 'Quầy 02',
};

const serviceData = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE',
};

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe('/api/counter BFF routes', () => {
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

  describe('strict route surface', () => {
    it('exposes exactly the seven queue routes', () => {
      const routeRoot = join(process.cwd(), 'src/app/api/counter/queue');
      const routeFiles = listFiles(routeRoot)
        .filter((file) => file.endsWith('route.ts'))
        .map((file) => file.slice(routeRoot.length + 1).replaceAll('\\', '/'))
        .sort();

      expect(routeFiles).toEqual([
        'call-next/route.ts',
        'tickets/[id]/complete/route.ts',
        'tickets/[id]/immediate-intake/route.ts',
        'tickets/[id]/no-show/route.ts',
        'tickets/[id]/provider/route.ts',
        'tickets/[id]/recall/route.ts',
        'tickets/[id]/serve/route.ts',
      ]);
    });
  });

  describe('session enforcement', () => {
    const endpointInvocations: Array<{ name: string; invoke: () => Promise<Response> }> = [
      {
        name: 'snapshot',
        invoke: () => getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`)),
      },
      {
        name: 'services',
        invoke: () => getServices(new Request(`${LOCAL_ORIGIN}/api/counter/services`)),
      },
      {
        name: 'call-next',
        invoke: () =>
          postCallNext(
            mutationRequest('/api/counter/queue/call-next', {
              serviceId: 'svc-1',
              counterLabel: 'Quầy 02',
            })
          ),
      },
      {
        name: 'recall',
        invoke: () =>
          postRecall(
            mutationRequest('/api/counter/queue/tickets/t-1/recall', { expectedVersion: 2 }),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
      {
        name: 'serve',
        invoke: () =>
          postServe(
            mutationRequest('/api/counter/queue/tickets/t-1/serve', { expectedVersion: 2 }),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
      {
        name: 'complete',
        invoke: () =>
          postComplete(
            mutationRequest('/api/counter/queue/tickets/t-1/complete', { expectedVersion: 2 }),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
      {
        name: 'no-show',
        invoke: () =>
          postNoShow(
            mutationRequest('/api/counter/queue/tickets/t-1/no-show', { expectedVersion: 2 }),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
      {
        name: 'ticket-provider',
        invoke: () =>
          patchTicketProvider(
            mutationRequest(
              '/api/counter/queue/tickets/t-1/provider',
              { providerId: 'staff-1', expectedVersion: 2 },
              {},
              'PATCH'
            ),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
      {
        name: 'ticket-immediate-intake',
        invoke: () =>
          postTicketImmediateIntake(
            mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
              expectedVersion: 2,
            }),
            { params: Promise.resolve({ id: 't-1' }) }
          ),
      },
    ];

    it.each(endpointInvocations)(
      'rejects unauthenticated $name requests with 401',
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
      'rejects disallowed roles on $name with 403',
      async ({ invoke }) => {
        stubSession({
          primaryRole: 'SUPERADMIN',
          roles: ['SUPERADMIN'],
          tenantCode: null,
        });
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

    it('accepts TENANT_ADMIN Tenant Staff sessions on read and transition routes', async () => {
      stubSession({
        userId: 'ta-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        primaryRole: 'TENANT_ADMIN',
        roles: ['TENANT_ADMIN'],
      });
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: ticketData }));

      const response = await postComplete(
        mutationRequest('/api/counter/queue/tickets/t-1/complete', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(response.status).toBe(200);
    });

    it('rejects mutation requests without a same-origin Origin header', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const request = mutationRequest('/api/counter/queue/call-next', { serviceId: 'svc-1' });
      request.headers.delete('origin');

      const response = await postCallNext(request);

      expect(response.status).toBe(403);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/counter/snapshot', () => {
    it('fetches tenant timezone, then board, appointments, and today tickets in parallel with server-derived headers', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(boardData, { Date: 'Sun, 20 Dec 2026 10:00:00 GMT' }))
        .mockResolvedValueOnce(backendOk([appointmentData]))
        .mockResolvedValueOnce(backendOk([ticketData]));

      const response = await getSnapshot(
        new Request(`${LOCAL_ORIGIN}/api/counter/snapshot?serviceId=%20svc-1%20`, {
          headers: { 'X-Tenant-Code': 'attacker-tenant' },
        })
      );

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy).toHaveBeenCalledTimes(4);

      const workDate = toTenantWorkDate(Date.now(), 'UTC');
      const calls = fetchSpy.mock.calls;
      expect(calls[0]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/public/calendar/settings`);
      expect(calls[1]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/queue/board?serviceId=svc-1`);
      expect(calls[2]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/appointments`);
      expect(calls[3]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/tickets?workDate=${workDate}`);

      for (const call of calls.slice(1)) {
        const init = call[1];
        const headers = headersOf(init);
        expect(init?.method).toBe('GET');
        expect(init?.cache).toBe('no-store');
        expect(headers.get('authorization')).toBe('Bearer counter-jwt');
        expect(headers.get('x-tenant-code')).toBe('pk-alpha');
        expect(headers.get('accept')).toBe('application/json');
      }

      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: {
          board: { workDate: '2026-12-20', serviceId: 'svc-1', servicePoints: [] },
          appointments: [{ id: 'apt-1', requestedProviderId: 'staff-1' }],
          tickets: [{ id: 't-1', ticketCode: 'A-001', status: 'CALLING' }],
          serverTimeUtc: '2026-12-20T10:00:00.000Z',
          tenantTimeZone: 'UTC',
        },
      });

      // Second call within the 60s TTL hits the timezone cache and performs only the 3 parallel fetches.
      fetchSpy.mockClear();
      fetchSpy
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(backendOk([]))
        .mockResolvedValueOnce(backendOk([]));

      const cachedResponse = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(cachedResponse.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/queue/board`);
      expect(fetchSpy.mock.calls[1]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/appointments`);
      expect(fetchSpy.mock.calls[2]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/tickets?workDate=${workDate}`
      );
    });

    it('queries /api/v1/tickets with the Tenant timeZone workDate for ICT, UTC, and America/Los_Angeles', async () => {
      jest.useFakeTimers();
      // 2026-11-30T17:30:00Z -> 2026-12-01 in Asia/Ho_Chi_Minh, 2026-11-30 in UTC & America/Los_Angeles.
      jest.setSystemTime(new Date('2026-11-30T17:30:00Z'));

      try {
        for (const [tenantCode, timeZone, expectedWorkDate] of [
          ['pk-ict', 'Asia/Ho_Chi_Minh', '2026-12-01'],
          ['pk-utc', 'UTC', '2026-11-30'],
          ['pk-la', 'America/Los_Angeles', '2026-11-30'],
        ] as const) {
          stubSession({ tenantCode });
          const fetchSpy = jest
            .spyOn(global, 'fetch')
            .mockResolvedValueOnce(backendOk({ timeZone }))
            .mockResolvedValueOnce(backendOk({ ...boardData, workDate: expectedWorkDate }))
            .mockResolvedValueOnce(backendOk([]))
            .mockResolvedValueOnce(backendOk([]));

          const response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));

          expect(response.status).toBe(200);
          expect(fetchSpy.mock.calls[3]?.[0]).toBe(
            `${BACKEND_ORIGIN}/api/v1/tickets?workDate=${expectedWorkDate}`
          );
          await expect(response.json()).resolves.toMatchObject({
            success: true,
            data: { tenantTimeZone: timeZone },
          });
          fetchSpy.mockRestore();
        }
      } finally {
        jest.useRealTimers();
      }
    });

    it('falls back to UTC tenantTimeZone when calendar settings fetch fails', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date('2026-11-30T17:30:00Z'));

      try {
        const fetchSpy = jest
          .spyOn(global, 'fetch')
          .mockRejectedValueOnce(new Error('settings down'))
          .mockResolvedValueOnce(backendOk({ ...boardData, workDate: '2026-11-30' }))
          .mockResolvedValueOnce(backendOk([]))
          .mockResolvedValueOnce(backendOk([]));

        const response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
        expect(response.status).toBe(200);
        expect(fetchSpy.mock.calls[3]?.[0]).toBe(
          `${BACKEND_ORIGIN}/api/v1/tickets?workDate=2026-11-30`
        );
        await expect(response.json()).resolves.toMatchObject({
          success: true,
          data: { tenantTimeZone: 'UTC' },
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('maps upstream board.specialists to board.servicePoints', async () => {
      const boardWithSpecialists = {
        ...boardData,
        specialists: [
          {
            staffId: 'sp-1',
            staffCode: 'STF-001',
            fullName: 'Bác sĩ Lan',
            busyServingCount: 0,
            servedCountToday: 4,
            available: true,
          },
        ],
      };
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(boardWithSpecialists))
        .mockResolvedValueOnce(backendOk([]))
        .mockResolvedValueOnce(backendOk([]));

      const response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data.board.servicePoints).toEqual([
        {
          staffId: 'sp-1',
          staffCode: 'STF-001',
          fullName: 'Bác sĩ Lan',
          busyServingCount: 0,
          servedCountToday: 4,
          available: true,
        },
      ]);
      expect(body.data.board.specialists).toBeUndefined();
    });

    it('omits blank serviceId and falls back to another upstream Date header', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(
          backendOk([appointmentData], { Date: 'Sun, 20 Dec 2026 10:00:05 GMT' })
        )
        .mockResolvedValueOnce(backendOk([ticketData]));

      const response = await getSnapshot(
        new Request(`${LOCAL_ORIGIN}/api/counter/snapshot?serviceId=%20%20`)
      );

      expect(fetchSpy.mock.calls[1]?.[0]).toBe(`${BACKEND_ORIGIN}/api/v1/queue/board`);
      const body = (await response.json()) as {
        data: { serverTimeUtc: string | null };
      };
      expect(body.data.serverTimeUtc).toBe('2026-12-20T10:00:05.000Z');
    });

    it('returns null serverTimeUtc when no upstream Date header is present', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(backendOk([]))
        .mockResolvedValueOnce(backendOk([]));

      const response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      const body = (await response.json()) as { data: { serverTimeUtc: string | null } };
      expect(body.data.serverTimeUtc).toBeNull();
    });

    it('maps upstream failures from any snapshot source into plain Vietnamese errors', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(
          jsonResponse(
            {
              success: false,
              errorCode: 'SYS_006',
              message: 'Raw Spring invalid parameter',
            },
            400
          )
        )
        .mockResolvedValueOnce(backendOk([]));

      const response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_006',
        message: 'Thông tin lọc hoặc tham số không hợp lệ. Vui lòng kiểm tra lại và thử lại.',
      });
    });

    it('returns 502 when any snapshot payload is malformed', async () => {
      const malformedBoard = {
        waitingTickets: [{ id: 't-1', ticketCode: 'A-001', status: 'BOGUS' }],
      };
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockResolvedValueOnce(backendOk(malformedBoard))
        .mockResolvedValueOnce(backendOk([]))
        .mockResolvedValueOnce(backendOk([]));

      let response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });

      // Subsequent calls hit the timezone cache so only 3 upstream fetches run.
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(backendOk([{ id: '', appointmentCode: 'APT', status: 'CONFIRMED' }]))
        .mockResolvedValueOnce(backendOk([]));
      response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(502);

      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk(boardData))
        .mockResolvedValueOnce(backendOk([]))
        .mockResolvedValueOnce(backendOk([{ id: '', ticketCode: '', status: 'WAITING' }]));
      response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(502);
    });

    it('maps missing backend configuration and network failures', async () => {
      process.env.NEXTTURN_BACKEND_URL = '';
      let response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(500);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });

      process.env.NEXTTURN_BACKEND_URL = BACKEND_ORIGIN;
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ timeZone: 'UTC' }))
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'))
        .mockRejectedValueOnce(new Error('offline'));
      response = await getSnapshot(new Request(`${LOCAL_ORIGIN}/api/counter/snapshot`));
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });
  });

  describe('GET /api/counter/services', () => {
    it('proxies public services as cached metadata with server-derived headers', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: [
            serviceData,
            { ...serviceData, id: 'svc-2', serviceCode: 'SVC-0002', status: 'INACTIVE' },
          ],
        })
      );

      const response = await getServices(new Request(`${LOCAL_ORIGIN}/api/counter/services`));

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(
        `${BACKEND_ORIGIN}/api/v1/public/services?page=0&size=100&sort=serviceCode%2Casc`
      );
      const headers = headersOf(init);
      expect(init?.method).toBe('GET');
      expect(init?.cache).toBe('no-store');
      expect(headers.get('authorization')).toBe('Bearer counter-jwt');
      expect(headers.get('x-tenant-code')).toBe('pk-alpha');

      const body = (await response.json()) as { success: boolean; data: Array<{ id: string }> };
      expect(body.success).toBe(true);
      expect(body.data).toEqual([
        {
          id: 'svc-1',
          serviceCode: 'SVC-0001',
          serviceName: 'Khám tổng quát',
          standardDuration: 15,
          price: 150000,
          status: 'ACTIVE',
          createdAt: null,
          updatedAt: null,
        },
      ]);
    });

    it('returns 502 on malformed service catalog payloads', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendOk([{ id: '', serviceCode: 'SVC', serviceName: 'X', status: 'ACTIVE' }])
        );

      const response = await getServices(new Request(`${LOCAL_ORIGIN}/api/counter/services`));
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });
    });

    it('maps upstream public service failures', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse({ success: false, errorCode: 'SYS_006', message: 'Raw param error' }, 400)
        );

      const response = await getServices(new Request(`${LOCAL_ORIGIN}/api/counter/services`));
      expect(response.status).toBe(400);
      const body = (await response.json()) as { message: string };
      expect(body.message).not.toContain('SYS_006');
      expect(body.message).not.toContain('chuyên viên');
    });
  });

  describe('POST /api/counter/queue/call-next', () => {
    it('forwards valid OpenAPI fields with expectedVersion excluded and rewrites errors', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...ticketData, status: 'CALLING', version: 3 }));

      const response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: ' svc-1 ',
          counterStaffId: ' staff-1 ',
          counterLabel: ' Quầy 02 ',
          unknownField: 'dropped',
        })
      );

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/queue/call-next`);
      expect(init?.method).toBe('POST');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      expect(headersOf(init).get('content-type')).toBe('application/json');
      expect(JSON.parse(String(init?.body))).toEqual({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { id: 't-1', status: 'CALLING', version: 3 },
      });
    });

    it('forwards counterStaffId only for TENANT_ADMIN callers', async () => {
      stubSession({
        userId: 'ta-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        primaryRole: 'TENANT_ADMIN',
        roles: ['TENANT_ADMIN'],
      });
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...ticketData, status: 'CALLING', version: 3 }));

      const response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: 'svc-1',
          counterStaffId: ' staff-1 ',
          counterLabel: 'Quầy 02',
        })
      );

      expect(response.status).toBe(200);
      const [, init] = fetchSpy.mock.calls[0] ?? [];
      expect(JSON.parse(String(init?.body))).toEqual({
        serviceId: 'svc-1',
        counterLabel: 'Quầy 02',
        counterStaffId: 'staff-1',
      });
    });

    it('rejects missing serviceId with SYS_002 field errors before calling upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', { counterLabel: 'Quầy 02' })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { serviceId: 'Vui lòng chọn dịch vụ.' },
      });
    });

    it('rejects malformed JSON and overlong labels', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      let response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', '{not-json')
      );
      expect(response.status).toBe(400);
      response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: 'svc-1',
          counterLabel: 'x'.repeat(51),
        })
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps COUNTER_007 and QUEUE_009 to plain Vietnamese recovery messages', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'COUNTER_007',
            message: 'Quầy đang có lượt giao dịch chưa hoàn tất.',
          },
          409
        )
      );
      let response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: 'svc-1',
          counterLabel: 'Quầy 02',
        })
      );
      expect(response.status).toBe(409);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('COUNTER_007');
      expect(body.message).not.toContain('COUNTER_007');
      expect(body.message).toContain('lượt hiện tại');

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_009',
            message: 'Hiện toàn bộ chuyên viên phụ trách dịch vụ đang bận.',
          },
          409
        )
      );
      response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: 'svc-1',
          counterLabel: 'Quầy 02',
        })
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_009');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
      expect(body.message.toLowerCase()).toContain('điểm phục vụ');
    });

    it('returns 502 when the transition response ticket is malformed', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ id: '', ticketCode: '', status: 'BOGUS' }));

      const response = await postCallNext(
        mutationRequest('/api/counter/queue/call-next', {
          serviceId: 'svc-1',
          counterLabel: 'Quầy 02',
        })
      );
      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });
    });
  });

  describe('POST /api/counter/queue/tickets/[id]/* transitions', () => {
    const transitions = [
      {
        action: 'recall',
        handler: postRecall,
        body: { expectedVersion: 2, counterLabel: 'Phòng 201', extra: 'drop' },
        expectedBody: { expectedVersion: 2, counterLabel: 'Phòng 201' },
      },
      {
        action: 'serve',
        handler: postServe,
        body: { expectedVersion: 2, providerId: 'staff-1', counterLabel: 'drop' },
        expectedBody: { expectedVersion: 2, providerId: 'staff-1' },
      },
      {
        action: 'complete',
        handler: postComplete,
        body: { expectedVersion: 3 },
        expectedBody: { expectedVersion: 3 },
      },
      {
        action: 'no-show',
        handler: postNoShow,
        body: { expectedVersion: 4 },
        expectedBody: { expectedVersion: 4 },
      },
    ] as const;

    it.each(transitions)(
      'forwards $action to the matching backend path with Authorization, X-Tenant-Code, and body',
      async ({ action, handler, body, expectedBody }) => {
        const fetchSpy = jest
          .spyOn(global, 'fetch')
          .mockResolvedValueOnce(backendOk({ ...ticketData, id: 't-1' }));

        const response = await handler(
          mutationRequest(`/api/counter/queue/tickets/t-1/${action}`, body),
          { params: Promise.resolve({ id: 't-1' }) }
        );

        expect(response.status).toBe(200);
        const [url, init] = fetchSpy.mock.calls[0] ?? [];
        expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/queue/tickets/t-1/${action}`);
        expect(init?.method).toBe('POST');
        expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
        expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
        expect(headersOf(init).get('content-type')).toBe('application/json');
        expect(JSON.parse(String(init?.body))).toEqual(expectedBody);
        await expect(response.json()).resolves.toMatchObject({
          success: true,
          data: { id: 't-1' },
        });
      }
    );

    it('encodes ticket ids and rejects blank ticket ids before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk(ticketData));

      let response = await postRecall(
        mutationRequest('/api/counter/queue/tickets/t%201/recall', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: 't 1' }) }
      );
      expect(response.status).toBe(200);
      expect(fetchSpy.mock.calls[0]?.[0]).toBe(
        `${BACKEND_ORIGIN}/api/v1/queue/tickets/t%201/recall`
      );

      response = await postRecall(
        mutationRequest('/api/counter/queue/tickets/%20/recall', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
      });
    });

    it('rejects invalid expectedVersion and malformed bodies before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      let response = await postComplete(
        mutationRequest('/api/counter/queue/tickets/t-1/complete', { expectedVersion: '2' }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { expectedVersion: expect.any(String) },
      });

      response = await postServe(
        mutationRequest('/api/counter/queue/tickets/t-1/serve', '{bad-json'),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps QUEUE_012 and QUEUE_011 into plain recovery messages without raw codes', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_012',
            message: 'Trạng thái phiếu vé đã bị thay đổi bởi thao tác khác.',
          },
          409
        )
      );

      let response = await postComplete(
        mutationRequest('/api/counter/queue/tickets/t-1/complete', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(409);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_012');
      expect(body.message).not.toContain('QUEUE_012');
      expect(body.message).toContain('Phiếu thứ tự');

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_011',
            message: 'Chỉ được đánh dấu vắng mặt sau khi đã gọi lại tối thiểu 3 lần.',
          },
          400
        )
      );
      response = await postNoShow(
        mutationRequest('/api/counter/queue/tickets/t-1/no-show', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(400);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_011');
      expect(body.message).not.toContain('QUEUE_011');
      expect(body.message).toContain('3 lần');
    });

    it('maps QUEUE_010 and SYS_002 field errors for serve', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_010',
            message: 'Chuyên viên được chọn hiện không khả dụng.',
          },
          409
        )
      );
      let response = await postServe(
        mutationRequest('/api/counter/queue/tickets/t-1/serve', {
          expectedVersion: 2,
          providerId: 'staff-1',
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(409);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_010');
      expect(body.message.toLowerCase()).toContain('điểm phục vụ');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_002',
            message: 'Validation failed',
            data: { providerId: 'Chuyên viên không hợp lệ' },
          },
          400
        )
      );
      response = await postServe(
        mutationRequest('/api/counter/queue/tickets/t-1/serve', {
          expectedVersion: 2,
          providerId: 'staff-1',
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(400);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.message).not.toContain('SYS_002');
    });

    it('maps QUEUE_008 on recall with plain Vietnamese copy', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_008',
            message: 'Hàng đợi hiện đang trống.',
          },
          404
        )
      );

      const response = await postRecall(
        mutationRequest('/api/counter/queue/tickets/t-1/recall', { expectedVersion: 2 }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(404);
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_008');
      expect(body.message).not.toContain('QUEUE_008');
    });
  });

  describe('PATCH /api/counter/queue/tickets/[id]/provider', () => {
    it('forwards the OpenAPI reassignment payload to the backend provider endpoint', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendOk({ ...ticketData, status: 'WAITING', version: 3, providerId: 'sp-2' })
        );

      const response = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t%201/provider',
          {
            providerId: ' sp-2 ',
            reason: ' Điểm phục vụ đang bận ',
            expectedVersion: 2,
            unknownField: 'dropped',
          },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't 1' }) }
      );

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/queue/tickets/t%201/provider`);
      expect(init?.method).toBe('PATCH');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      expect(headersOf(init).get('content-type')).toBe('application/json');
      expect(JSON.parse(String(init?.body))).toEqual({
        providerId: 'sp-2',
        reason: 'Điểm phục vụ đang bận',
        expectedVersion: 2,
      });
      expect(response.headers.get('cache-control')).toBe('no-store');
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { id: 't-1', version: 3, providerId: 'sp-2' },
      });
    });

    it('forwards a pooled auto-routing request without an explicit Service Point', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...ticketData, providerId: null }));

      const response = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t-1/provider',
          { autoRoute: true },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(response.status).toBe(200);
      const [, init] = fetchSpy.mock.calls[0] ?? [];
      expect(JSON.parse(String(init?.body))).toEqual({ autoRoute: true });
    });

    it('rejects an ambiguous reassignment selection with SYS_002 before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const both = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t-1/provider',
          { providerId: 'sp-2', autoRoute: true },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(both.status).toBe(400);
      await expect(both.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { providerId: 'Không thể vừa chọn Điểm phục vụ thay thế vừa bật Tự động cân bằng.' },
      });

      const neither = await patchTicketProvider(
        mutationRequest('/api/counter/queue/tickets/t-1/provider', {}, {}, 'PATCH'),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(neither.status).toBe(400);
      await expect(neither.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
        data: { providerId: 'Vui lòng chọn Điểm phục vụ thay thế hoặc bật Tự động cân bằng.' },
      });

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects a cross-origin PATCH with 403 before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const request = mutationRequest(
        '/api/counter/queue/tickets/t-1/provider',
        { providerId: 'sp-2' },
        { Origin: 'https://attacker.example' },
        'PATCH'
      );

      const response = await patchTicketProvider(request, {
        params: Promise.resolve({ id: 't-1' }),
      });

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_009',
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects blank ticket ids and malformed bodies before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const blankId = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/%20/provider',
          { providerId: 'sp-2' },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: '   ' }) }
      );
      expect(blankId.status).toBe(400);
      await expect(blankId.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
      });

      const malformed = await patchTicketProvider(
        mutationRequest('/api/counter/queue/tickets/t-1/provider', '{bad-json', {}, 'PATCH'),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(malformed.status).toBe(400);

      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps QUEUE_012 and QUEUE_010 conflicts to plain Vietnamese recovery copy', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_012',
            message: 'Trạng thái phiếu vé đã bị thay đổi bởi thao tác khác.',
          },
          409
        )
      );

      let response = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t-1/provider',
          { providerId: 'sp-2', expectedVersion: 1 },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(409);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_012');
      expect(body.message).not.toContain('QUEUE_012');
      expect(body.message).toContain('Phiếu thứ tự');

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_010',
            message: 'Chuyên viên được chọn hiện không khả dụng.',
          },
          409
        )
      );
      response = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t-1/provider',
          { providerId: 'sp-2' },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(409);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_010');
      expect(body.message.toLowerCase()).toContain('điểm phục vụ');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
    });

    it('returns 502 when the reassigned ticket payload is malformed', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ id: '', ticketCode: '', status: 'BOGUS' }));

      const response = await patchTicketProvider(
        mutationRequest(
          '/api/counter/queue/tickets/t-1/provider',
          { providerId: 'sp-2' },
          {},
          'PATCH'
        ),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });
    });
  });

  describe('POST /api/counter/queue/tickets/[id]/immediate-intake', () => {
    it('forwards the immediate intake selection and optimistic version', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          backendOk({ ...ticketData, status: 'SERVING', version: 4, providerId: 'sp-2' })
        );

      const response = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t%201/immediate-intake', {
          providerId: ' sp-2 ',
          reason: ' Khách đến đúng giờ ',
          counterLabel: 'Quầy 01',
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't 1' }) }
      );

      expect(response.status).toBe(200);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/queue/tickets/t%201/immediate-intake`);
      expect(init?.method).toBe('POST');
      expect(headersOf(init).get('authorization')).toBe('Bearer counter-jwt');
      expect(headersOf(init).get('x-tenant-code')).toBe('pk-alpha');
      expect(JSON.parse(String(init?.body))).toEqual({
        providerId: 'sp-2',
        reason: 'Khách đến đúng giờ',
        counterLabel: 'Quầy 01',
        expectedVersion: 3,
      });
      await expect(response.json()).resolves.toMatchObject({
        success: true,
        data: { id: 't-1', status: 'SERVING', providerId: 'sp-2' },
      });
    });

    it('rejects a cross-origin intake request with 403 before upstream', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');
      const request = mutationRequest(
        '/api/counter/queue/tickets/t-1/immediate-intake',
        { expectedVersion: 3 },
        { Origin: 'https://attacker.example' }
      );

      const response = await postTicketImmediateIntake(request, {
        params: Promise.resolve({ id: 't-1' }),
      });

      expect(response.status).toBe(403);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps QUEUE_009 and TICKET_002 conflicts without leaking raw codes', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'QUEUE_009',
            message: 'Hiện toàn bộ chuyên viên phụ trách dịch vụ Khám tổng quát đang bận.',
          },
          409
        )
      );

      let response = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(409);
      let body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('QUEUE_009');
      expect(body.message).not.toContain('QUEUE_009');
      expect(body.message.toLowerCase()).toContain('điểm phục vụ');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');

      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            errorCode: 'TICKET_002',
            message: 'Không thể tiếp nhận ngay vé [A-001] từ trạng thái SERVING sang SERVING.',
          },
          400
        )
      );
      response = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(response.status).toBe(400);
      body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('TICKET_002');
      expect(body.message).not.toContain('TICKET_002');
      expect(body.message).toContain('Trạng thái phiếu thứ tự đã thay đổi');
    });

    it('forwards counterStaffId overrides only for TENANT_ADMIN callers', async () => {
      stubSession({
        userId: 'ta-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        primaryRole: 'TENANT_ADMIN',
        roles: ['TENANT_ADMIN'],
      });
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValue(backendOk({ ...ticketData, status: 'SERVING' }));

      await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
          counterStaffId: 'staff-9',
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({
        counterStaffId: 'staff-9',
        expectedVersion: 3,
      });

      stubSession();
      await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
          counterStaffId: 'staff-9',
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
        expectedVersion: 3,
      });
    });

    it('accepts an empty request body and rejects malformed JSON with 400', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(backendOk({ ...ticketData, status: 'SERVING' }));

      const emptyResponse = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', ''),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(emptyResponse.status).toBe(200);
      expect(JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body))).toEqual({});

      const badResponse = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', '{invalid'),
        { params: Promise.resolve({ id: 't-1' }) }
      );
      expect(badResponse.status).toBe(400);
      await expect(badResponse.json()).resolves.toMatchObject({ errorCode: 'SYS_002' });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('returns 502 when the immediate intake response ticket is malformed', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(backendOk({ id: 't-1' }));

      const response = await postTicketImmediateIntake(
        mutationRequest('/api/counter/queue/tickets/t-1/immediate-intake', {
          expectedVersion: 3,
        }),
        { params: Promise.resolve({ id: 't-1' }) }
      );

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_005' });
    });
  });
});
