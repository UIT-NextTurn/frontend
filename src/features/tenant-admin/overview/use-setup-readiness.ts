'use client';

import { useQuery } from '@tanstack/react-query';

import type { ReceptionPointItem } from '@/features/tenant-admin/reception-points/reception-points.schema';
import {
  getTenantTodayIso,
  type ShiftItem,
} from '@/features/tenant-admin/schedule/schedule.schema';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import type { StaffItem } from '@/features/tenant-admin/staff/staff-directory.schema';
import { parseTenantAdminResponse } from '@/features/tenant-admin/tenant-admin-api';
import type { PaginatedResult } from '@/lib/bff/pagination';
import { DEFAULT_TENANT_TIMEZONE } from '@/lib/bff/server-clock';

const SETUP_SERVICES_ENDPOINT = '/api/tenant/services?status=ACTIVE&size=1&page=1';
const SETUP_SERVICE_POINTS_ENDPOINT = '/api/tenant/staff?role=SERVICE_POINT&size=100&page=1';
const SETUP_SHIFTS_ENDPOINT = '/api/tenant/calendar/shifts';
const SETUP_RECEPTION_POINTS_ENDPOINT = '/api/tenant/reception-points';

export type SetupStepId = 'services' | 'staff' | 'schedule' | 'reception-points';

export interface SetupChecklistStep {
  id: SetupStepId;
  order: number;
  title: string;
  description: string;
  actionLabel: string;
  path: SetupStepId;
  completed: boolean;
}

export interface SetupReadinessResult {
  steps: SetupChecklistStep[];
  completedCount: number;
  totalSteps: number;
  isAllComplete: boolean;
  nextStepId: SetupStepId | null;
  isLoading: boolean;
  isError: boolean;
}

export const setupReadinessQueryKey = (tenantSlug: string) =>
  ['tenant-admin-overview', tenantSlug, 'setup-readiness'] as const;

interface SetupReadinessSnapshot {
  hasActiveService: boolean;
  hasAssignedActiveServicePoint: boolean;
  hasUpcomingShift: boolean;
  hasActiveReceptionPoint: boolean;
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
    signal,
  });
  return parseTenantAdminResponse<T>(response);
}

export function evaluateSetupReadiness(params: {
  activeServices: PaginatedResult<ServiceItem>;
  servicePoints: PaginatedResult<StaffItem>;
  shifts: ShiftItem[];
  receptionPoints: ReceptionPointItem[];
  todayIso: string;
}): SetupReadinessSnapshot {
  const hasActiveService =
    params.activeServices.totalElements > 0 ||
    params.activeServices.items.some((service) => service.status === 'ACTIVE');

  const hasAssignedActiveServicePoint = params.servicePoints.items.some(
    (staff) =>
      staff.status === 'ACTIVE' &&
      (staff.assignedServices ?? []).some((service) => service.status === 'ACTIVE')
  );

  const hasUpcomingShift = params.shifts.some(
    (shift) => shift.status !== 'CANCELLED' && shift.workDate >= params.todayIso
  );

  const hasActiveReceptionPoint = params.receptionPoints.some((point) => point.status === 'ACTIVE');

  return {
    hasActiveService,
    hasAssignedActiveServicePoint,
    hasUpcomingShift,
    hasActiveReceptionPoint,
  };
}

async function fetchSetupReadiness(
  signal: AbortSignal,
  tenantTimeZone: string
): Promise<SetupReadinessSnapshot> {
  const todayIso = getTenantTodayIso(tenantTimeZone);
  const shiftsUrl = `${SETUP_SHIFTS_ENDPOINT}?startDate=${encodeURIComponent(todayIso)}`;

  const [activeServices, servicePoints, shifts, receptionPoints] = await Promise.all([
    fetchJson<PaginatedResult<ServiceItem>>(SETUP_SERVICES_ENDPOINT, signal),
    fetchJson<PaginatedResult<StaffItem>>(SETUP_SERVICE_POINTS_ENDPOINT, signal),
    fetchJson<ShiftItem[]>(shiftsUrl, signal),
    fetchJson<ReceptionPointItem[]>(SETUP_RECEPTION_POINTS_ENDPOINT, signal),
  ]);

  return evaluateSetupReadiness({
    activeServices,
    servicePoints,
    shifts,
    receptionPoints,
    todayIso,
  });
}

function buildSteps(snapshot: SetupReadinessSnapshot): SetupChecklistStep[] {
  return [
    {
      id: 'services',
      order: 1,
      title: 'Tạo dịch vụ hoạt động',
      description: 'Thiết lập ít nhất một dịch vụ kèm thời lượng chuẩn và đơn giá.',
      actionLabel: 'Tạo dịch vụ',
      path: 'services',
      completed: snapshot.hasActiveService,
    },
    {
      id: 'staff',
      order: 2,
      title: 'Tạo Điểm phục vụ và phân công dịch vụ',
      description: 'Thêm Điểm phục vụ đang hoạt động và phân công ít nhất một dịch vụ.',
      actionLabel: 'Quản lý nhân sự',
      path: 'staff',
      completed: snapshot.hasAssignedActiveServicePoint,
    },
    {
      id: 'schedule',
      order: 3,
      title: 'Lập lịch ca làm việc',
      description: 'Tạo ít nhất một ca làm việc từ hôm nay trở đi để mở khung giờ.',
      actionLabel: 'Mở lịch ca',
      path: 'schedule',
      completed: snapshot.hasUpcomingShift,
    },
    {
      id: 'reception-points',
      order: 4,
      title: 'Tạo điểm tiếp đón QR',
      description: 'Tạo điểm tiếp đón đang hoạt động để khách quét mã nhận số thứ tự.',
      actionLabel: 'Tạo điểm tiếp đón',
      path: 'reception-points',
      completed: snapshot.hasActiveReceptionPoint,
    },
  ];
}

/**
 * Computes 4-step tenant setup readiness from existing same-origin tenant BFF
 * endpoints. Isolated from `useLiveOverview` so readiness failures degrade
 * gracefully without blocking the live KPI dashboard or SSE stream.
 */
export function useSetupReadiness(
  tenantSlug: string,
  tenantTimeZone: string = DEFAULT_TENANT_TIMEZONE
): SetupReadinessResult {
  const query = useQuery<SetupReadinessSnapshot, Error>({
    queryKey: [...setupReadinessQueryKey(tenantSlug), tenantTimeZone],
    queryFn: ({ signal }) => fetchSetupReadiness(signal, tenantTimeZone),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (!query.data) {
    return {
      steps: [],
      completedCount: 0,
      totalSteps: 4,
      isAllComplete: false,
      nextStepId: null,
      isLoading: query.isPending,
      isError: query.isError,
    };
  }

  const steps = buildSteps(query.data);
  const completedCount = steps.filter((step) => step.completed).length;
  const nextStep = steps.find((step) => !step.completed) ?? null;

  return {
    steps,
    completedCount,
    totalSteps: steps.length,
    isAllComplete: completedCount === steps.length,
    nextStepId: nextStep ? nextStep.id : null,
    isLoading: false,
    isError: false,
  };
}
