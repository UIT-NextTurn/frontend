'use client';

import { useState } from 'react';

import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import {
  APPOINTED_SERVICE_POINT_LOCK_MESSAGE,
  AUTO_BALANCE_LABEL,
  SERVICE_POINT_DOCK_TITLE,
  buildServicePointDockItems,
  describeSelectedServicePointIssue,
} from './counter-service-point-dispatch';
import type { CounterSpecialistLoad } from './counter-snapshot.schema';
import { cn } from '@/lib/utils';

export interface CounterServicePointDockProps {
  specialists: CounterSpecialistLoad[];
  evaluation: CounterReservationEvaluation;
  selectedProviderId: string | null;
  isOverrideLocked: boolean;
  onSelectProvider: (providerId: string | null) => void;
  initialCollapsed?: boolean;
}

/**
 * Collapsible `260px` **Điểm phục vụ khả dụng** workload dock for the Counter
 * Workstation. Lists `specialists: SpecialistLoadResponse[]` with availability,
 * reservation badges, and ADR-0004 dispatch selection.
 */
export function CounterServicePointDock({
  specialists,
  evaluation,
  selectedProviderId,
  isOverrideLocked,
  onSelectProvider,
  initialCollapsed = false,
}: CounterServicePointDockProps) {
  const [isCollapsed, setIsCollapsed] = useState(initialCollapsed);

  const items = buildServicePointDockItems({
    specialists,
    evaluation,
    selectedProviderId,
    isOverrideLocked,
  });
  const selectedIssueMessage = describeSelectedServicePointIssue({
    selectedProviderId,
    specialists,
    evaluation,
  });

  if (isCollapsed) {
    return (
      <div data-testid="service-point-dock" className="flex w-10 shrink-0 justify-end">
        <button
          type="button"
          aria-expanded={false}
          aria-label={`Mở ${SERVICE_POINT_DOCK_TITLE}`}
          onClick={() => setIsCollapsed(false)}
          className="h-24 w-10 rounded-nt-pane border border-nt-rule-strong bg-nt-surface px-1 text-xs font-semibold text-nt-ink-muted transition-colors hover:bg-nt-brand-wash hover:text-nt-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border motion-reduce:transition-none"
        >
          Mở
        </button>
      </div>
    );
  }

  return (
    <aside
      data-testid="service-point-dock"
      aria-label={SERVICE_POINT_DOCK_TITLE}
      className="w-[260px] shrink-0 rounded-nt-pane border border-nt-rule bg-nt-surface p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold leading-[1.38] text-nt-ink">
          {SERVICE_POINT_DOCK_TITLE}
        </h2>
        <button
          type="button"
          aria-expanded={true}
          aria-label={`Thu gọn ${SERVICE_POINT_DOCK_TITLE}`}
          onClick={() => setIsCollapsed(true)}
          className="shrink-0 rounded-nt-control border border-nt-rule-strong px-1.5 py-0.5 text-[11px] font-medium text-nt-ink-muted transition-colors hover:bg-nt-brand-wash hover:text-nt-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border motion-reduce:transition-none"
        >
          Thu gọn
        </button>
      </div>

      {isOverrideLocked && (
        <p
          data-testid="dock-override-lock-message"
          role="status"
          className="mt-2 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2 py-1.5 text-[11px] font-medium text-nt-amber-ink"
        >
          {APPOINTED_SERVICE_POINT_LOCK_MESSAGE}
        </p>
      )}

      <div className="mt-3 space-y-2">
        <button
          type="button"
          data-testid="service-point-auto"
          aria-pressed={selectedProviderId === null}
          disabled={isOverrideLocked}
          onClick={() => onSelectProvider(null)}
          className={cn(
            'w-full rounded-nt-control border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border motion-reduce:transition-none',
            selectedProviderId === null
              ? 'border-nt-brand bg-nt-brand-wash font-semibold text-nt-brand'
              : 'border-nt-rule-strong bg-nt-well text-nt-ink hover:bg-nt-brand-wash',
            isOverrideLocked && 'cursor-not-allowed opacity-60'
          )}
        >
          <span className="block">{AUTO_BALANCE_LABEL}</span>
          <span className="mt-0.5 block text-[11px] font-normal text-nt-ink-muted">
            Hệ thống chọn Điểm phục vụ ít tải nhất.
          </span>
        </button>

        {selectedIssueMessage && !isOverrideLocked && (
          <p
            data-testid="dock-selection-helper"
            role="alert"
            className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-2 py-1.5 text-[11px] font-medium text-nt-crimson-ink"
          >
            {selectedIssueMessage}
          </p>
        )}

        {items.length === 0 ? (
          <p className="text-xs text-nt-ink-subtle">Chưa có Điểm phục vụ khả dụng.</p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  data-testid={`service-point-${item.providerId ?? item.key}`}
                  data-state={item.state}
                  data-selected={item.selected ? 'true' : 'false'}
                  aria-pressed={item.selected}
                  disabled={!item.selectable}
                  onClick={() => {
                    if (item.providerId) {
                      onSelectProvider(item.providerId);
                    }
                  }}
                  className={cn(
                    'w-full rounded-nt-control border px-2.5 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border motion-reduce:transition-none',
                    item.selected
                      ? 'border-nt-brand bg-nt-brand-wash'
                      : 'border-nt-rule-strong bg-nt-well',
                    item.selectable ? 'hover:bg-nt-brand-wash' : 'cursor-not-allowed opacity-70'
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-medium text-nt-ink">{item.fullName}</span>
                    {item.selected && (
                      <span
                        data-testid={`service-point-selected-${item.providerId ?? item.key}`}
                        className="rounded-full border border-nt-brand-border bg-nt-surface px-1.5 py-0.5 text-[10px] font-semibold text-nt-brand"
                      >
                        Đang chọn
                      </span>
                    )}
                  </span>
                  <span
                    data-testid={`service-point-availability-${item.providerId ?? item.key}`}
                    className={cn(
                      'mt-1 block text-[11px] font-medium',
                      item.available ? 'text-nt-brand' : 'text-nt-crimson-ink'
                    )}
                  >
                    {item.availabilityLabel}
                  </span>
                  {item.reservationLabel && (
                    <span
                      data-testid={`service-point-reservation-${item.providerId ?? item.key}`}
                      className="mt-1 block rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-1.5 py-0.5 text-[11px] font-medium text-nt-amber-ink"
                    >
                      {item.reservationLabel}
                    </span>
                  )}
                  {item.commitmentLabel && (
                    <span
                      data-testid={`service-point-commitment-${item.providerId ?? item.key}`}
                      className="mt-1 block text-[11px] text-nt-ink-muted"
                    >
                      {item.commitmentLabel}
                    </span>
                  )}
                  <span className="mt-1 block text-[11px] text-nt-ink-muted">
                    Đang phục vụ: {item.busyServingCount}
                  </span>
                  <span className="block text-[11px] text-nt-ink-muted">
                    Đã phục vụ hôm nay: {item.servedCountToday}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
