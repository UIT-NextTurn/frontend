import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';

import {
  evaluateSetupReadiness,
  setupReadinessQueryKey,
  useSetupReadiness,
} from './use-setup-readiness';

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const emptyPage = {
  items: [],
  page: 1,
  size: 100,
  totalElements: 0,
  totalPages: 0,
  clamped: false,
};

describe('evaluateSetupReadiness', () => {
  it('enforces all four readiness rules including active service, assigned active service point, non-cancelled upcoming shift, and active reception point', () => {
    const todayIso = '2026-12-23';

    expect(
      evaluateSetupReadiness({
        activeServices: emptyPage,
        servicePoints: emptyPage,
        shifts: [],
        receptionPoints: [],
        todayIso,
      })
    ).toEqual({
      hasActiveService: false,
      hasAssignedActiveServicePoint: false,
      hasUpcomingShift: false,
      hasActiveReceptionPoint: false,
    });

    // Inactive service points, service points with only inactive services, cancelled or past shifts,
    // and inactive reception points do NOT satisfy readiness.
    expect(
      evaluateSetupReadiness({
        activeServices: {
          ...emptyPage,
          totalElements: 1,
          items: [
            {
              id: 'svc-1',
              serviceCode: 'SVC-001',
              serviceName: 'Khám tổng quát',
              standardDuration: 20,
              price: 150000,
              status: 'ACTIVE',
            },
          ],
        },
        servicePoints: {
          ...emptyPage,
          totalElements: 2,
          items: [
            {
              id: 'stf-inactive',
              staffCode: 'STF-001',
              fullName: 'Bác sĩ A',
              email: 'a@pk.vn',
              phoneNumber: '0901234567',
              role: 'SERVICE_POINT',
              status: 'INACTIVE',
              assignedServices: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 20,
                  price: 150000,
                  status: 'ACTIVE',
                },
              ],
            },
            {
              id: 'stf-unassigned',
              staffCode: 'STF-002',
              fullName: 'Bác sĩ B',
              email: 'b@pk.vn',
              phoneNumber: '0901234568',
              role: 'SERVICE_POINT',
              status: 'ACTIVE',
              assignedServices: [
                {
                  id: 'svc-old',
                  serviceCode: 'SVC-OLD',
                  serviceName: 'Dịch vụ cũ',
                  standardDuration: 15,
                  price: 100000,
                  status: 'INACTIVE',
                },
              ],
            },
          ],
        },
        shifts: [
          {
            id: 'sh-past',
            staffId: 'stf-unassigned',
            serviceId: 'svc-1',
            workDate: '2026-12-22',
            shiftStart: '08:00:00',
            shiftEnd: '12:00:00',
            status: 'SCHEDULED',
          },
          {
            id: 'sh-cancelled',
            staffId: 'stf-unassigned',
            serviceId: 'svc-1',
            workDate: '2026-12-23',
            shiftStart: '08:00:00',
            shiftEnd: '12:00:00',
            status: 'CANCELLED',
          },
        ],
        receptionPoints: [
          {
            id: 'rp-1',
            pointCode: 'LOBBY-01',
            pointName: 'Sảnh chính',
            qrMode: 'DYNAMIC',
            rotationSeconds: 60,
            status: 'INACTIVE',
          },
        ],
        todayIso,
      })
    ).toEqual({
      hasActiveService: true,
      hasAssignedActiveServicePoint: false,
      hasUpcomingShift: false,
      hasActiveReceptionPoint: false,
    });
  });
});

describe('useSetupReadiness', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches the four tenant BFF endpoints and computes partial progress', async () => {
    const todayIso = getTenantTodayIso();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/services?status=ACTIVE&size=1&page=1') {
        return jsonResponse({
          success: true,
          data: {
            ...emptyPage,
            size: 1,
            totalElements: 1,
            items: [
              {
                id: 'svc-1',
                serviceCode: 'SVC-001',
                serviceName: 'Khám tổng quát',
                standardDuration: 20,
                price: 150000,
                status: 'ACTIVE',
              },
            ],
          },
        });
      }
      if (url === '/api/tenant/staff?role=SERVICE_POINT&size=100&page=1') {
        return jsonResponse({ success: true, data: emptyPage });
      }
      if (url === `/api/tenant/calendar/shifts?startDate=${encodeURIComponent(todayIso)}`) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url === '/api/tenant/reception-points') {
        return jsonResponse({ success: true, data: [] });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { result } = renderHook(() => useSetupReadiness('pk-alpha'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(result.current.completedCount).toBe(1);
    expect(result.current.totalSteps).toBe(4);
    expect(result.current.isAllComplete).toBe(false);
    expect(result.current.nextStepId).toBe('staff');
    expect(result.current.steps[0].completed).toBe(true);
    expect(result.current.steps[1].completed).toBe(false);
  });

  it('degrades gracefully on fetch failure without throwing', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useSetupReadiness('pk-alpha'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.isError).toBe(true);
    expect(result.current.steps).toEqual([]);
    expect(setupReadinessQueryKey('pk-alpha')).toEqual([
      'tenant-admin-overview',
      'pk-alpha',
      'setup-readiness',
    ]);
  });

  it('queries shifts using the Tenant timezone at 2026-12-20T18:00:00Z and marks Step 3 complete for same-day UTC shifts', async () => {
    jest.useFakeTimers({
      doNotFake: [
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
        'setImmediate',
        'clearImmediate',
        'nextTick',
        'queueMicrotask',
        'performance',
      ],
    });
    jest.setSystemTime(new Date('2026-12-20T18:00:00Z'));

    try {
      const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url === '/api/tenant/services?status=ACTIVE&size=1&page=1') {
          return jsonResponse({ success: true, data: emptyPage });
        }
        if (url === '/api/tenant/staff?role=SERVICE_POINT&size=100&page=1') {
          return jsonResponse({ success: true, data: emptyPage });
        }
        if (url === '/api/tenant/calendar/shifts?startDate=2026-12-20') {
          return jsonResponse({
            success: true,
            data: [
              {
                id: 'sh-today-utc',
                staffId: 'stf-1',
                serviceId: 'svc-1',
                workDate: '2026-12-20',
                shiftStart: '08:00:00',
                shiftEnd: '12:00:00',
                status: 'SCHEDULED',
              },
            ],
          });
        }
        if (url === '/api/tenant/reception-points') {
          return jsonResponse({ success: true, data: [] });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      });

      const { result } = renderHook(() => useSetupReadiness('pk-alpha', 'UTC'), {
        wrapper: createWrapper(),
      });

      await waitFor(() => expect(result.current.isLoading).toBe(false));

      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/tenant/calendar/shifts?startDate=2026-12-20',
        expect.any(Object)
      );
      expect(result.current.steps.find((step) => step.id === 'schedule')?.completed).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
