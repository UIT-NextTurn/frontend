'use client';

import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { CardListSkeleton } from '@/components/ui/skeleton';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TenantQueryErrorAlert } from '@/features/tenant-admin/components/tenant-query-error-alert';
import {
  formatShortTime,
  type TimeSlotItem,
} from '@/features/tenant-admin/schedule/schedule.schema';
import type { ServiceItem } from '@/features/tenant-admin/services/service-catalog.schema';
import { parseTenantAdminResponse } from '@/features/tenant-admin/tenant-admin-api';

export interface SlotInspectorDrawerProps {
  tenantSlug: string;
  open: boolean;
  todayIso: string;
  allServices: ServiceItem[];
  onClose: () => void;
}

/**
 * Secondary drawer for inspecting generated Time Slot capacity, booked counts,
 * and remaining availability for a given Service and date.
 */
export function SlotInspectorDrawer({
  tenantSlug,
  open,
  todayIso,
  allServices,
  onClose,
}: SlotInspectorDrawerProps) {
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [inspectDate, setInspectDate] = useState(todayIso);
  const inspectServiceId = selectedServiceId || allServices[0]?.id || '';

  const inspectSlotsQuery = useQuery({
    queryKey: ['tenant-inspect-slots', tenantSlug, inspectServiceId, inspectDate],
    enabled: open && Boolean(inspectServiceId) && Boolean(inspectDate),
    queryFn: async () => {
      const response = await fetch(
        `/api/tenant/calendar/slots?serviceId=${encodeURIComponent(inspectServiceId)}&workDate=${encodeURIComponent(inspectDate)}&availableOnly=false`,
        { cache: 'no-store' }
      );
      return parseTenantAdminResponse<TimeSlotItem[]>(
        response,
        'Không thể tải danh sách khung giờ. Vui lòng thử lại.'
      );
    },
  });

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      title="Kiểm tra khung giờ"
      description="Xem sức chứa, số lượng đã đặt và chỗ trống của từng khung giờ theo dịch vụ và ngày."
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="inspect-service">Dịch vụ</Label>
            <Select
              id="inspect-service"
              value={inspectServiceId}
              onChange={(event) => setSelectedServiceId(event.target.value)}
              className="h-11 min-h-0 px-3 py-0"
            >
              <option value="">Chọn dịch vụ</option>
              {allServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.serviceName}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inspect-date">Ngày</Label>
            <Input
              id="inspect-date"
              type="date"
              value={inspectDate}
              onChange={(event) => setInspectDate(event.target.value)}
            />
          </div>
        </div>

        {inspectSlotsQuery.isLoading ? (
          <CardListSkeleton
            count={4}
            itemHeightClassName="h-9"
            surface="bare"
            compact
            label="Đang tải danh sách khung giờ…"
          />
        ) : !inspectServiceId ? (
          <p className="text-sm text-nt-ink-muted">Chọn dịch vụ và ngày để xem khung giờ.</p>
        ) : inspectSlotsQuery.isError ? (
          <TenantQueryErrorAlert
            error={inspectSlotsQuery.error}
            fallbackMessage="Không thể tải danh sách khung giờ. Vui lòng thử lại."
            isRetrying={inspectSlotsQuery.isFetching}
            onRetry={() => {
              void inspectSlotsQuery.refetch();
            }}
          />
        ) : (inspectSlotsQuery.data ?? []).length === 0 ? (
          <p className="text-sm text-nt-ink-muted">
            Không có khung giờ nào được tạo cho ngày đã chọn.
          </p>
        ) : (
          <div className="space-y-2">
            {(inspectSlotsQuery.data ?? []).map((slot) => (
              <div
                key={slot.id}
                className="flex items-center justify-between rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 font-tabular font-semibold text-nt-ink">
                  <CalendarClock
                    className="h-3.5 w-3.5 text-nt-brand"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>
                    {formatShortTime(slot.slotStart)} – {formatShortTime(slot.slotEnd)}
                  </span>
                </div>
                <div className="font-tabular text-nt-ink-muted">
                  Đã đặt <strong className="text-nt-ink">{slot.bookedCount}</strong> /{' '}
                  {slot.capacityPerSlot} · Còn trống{' '}
                  <strong className="text-nt-brand">{slot.availableCount}</strong>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </SlideOverDrawer>
  );
}
