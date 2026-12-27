'use client';

import { memo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import {
  APPOINTED_SERVICE_POINT_LOCK_MESSAGE,
  AUTO_BALANCE_LABEL,
  SERVICE_POINT_DOCK_TITLE,
  buildServicePointDockItems,
  describeSelectedServicePointIssue,
} from './counter-service-point-dispatch';
import type { CounterServicePointLoad } from './counter-snapshot.schema';

export interface CounterServicePointDockProps {
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  selectedProviderId: string | null;
  isOverrideLocked: boolean;
  onSelectProvider: (providerId: string | null) => void;
  initialCollapsed?: boolean;
}

/**
 * Collapsible `260px` **Điểm phục vụ khả dụng** workload dock for the Counter
 * Workstation. Lists `servicePoints: CounterServicePointLoad[]` with availability,
 * reservation badges, and ADR-0004 dispatch selection.
 */
export const CounterServicePointDock = memo(function CounterServicePointDock({
  servicePoints,
  evaluation,
  selectedProviderId,
  isOverrideLocked,
  onSelectProvider,
  initialCollapsed = false,
}: CounterServicePointDockProps) {
  const [isCollapsed, setIsCollapsed] = useState(initialCollapsed);

  const items = buildServicePointDockItems({
    servicePoints,
    evaluation,
    selectedProviderId,
    isOverrideLocked,
  });
  const selectedIssueMessage = describeSelectedServicePointIssue({
    selectedProviderId,
    servicePoints,
    evaluation,
  });

  return (
    <aside
      data-testid="service-point-dock"
      aria-label={SERVICE_POINT_DOCK_TITLE}
      className={
        isCollapsed
          ? 'flex w-11 shrink-0 justify-end'
          : 'flex w-full shrink-0 flex-col overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface lg:w-[260px]'
      }
    >
      <div
        className={
          isCollapsed
            ? 'flex justify-end'
            : 'flex min-h-[60px] items-center justify-between gap-2 border-b border-nt-rule bg-nt-surface px-3 py-1.5'
        }
      >
        {!isCollapsed ? (
          <h2 className="text-sm font-semibold leading-[1.38] text-nt-ink">
            {SERVICE_POINT_DOCK_TITLE}
          </h2>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={!isCollapsed}
          aria-label={
            isCollapsed ? `Mở ${SERVICE_POINT_DOCK_TITLE}` : `Thu gọn ${SERVICE_POINT_DOCK_TITLE}`
          }
          onClick={() => setIsCollapsed((previous) => !previous)}
          className={
            isCollapsed
              ? 'h-24 w-11 rounded-nt-pane bg-nt-surface px-1 text-xs text-nt-ink-muted hover:bg-nt-brand-wash hover:text-nt-brand'
              : 'shrink-0 px-2 text-xs font-medium text-nt-ink-muted hover:bg-nt-brand-wash hover:text-nt-brand'
          }
        >
          {isCollapsed ? 'Mở' : 'Thu gọn'}
        </Button>
      </div>

      {!isCollapsed ? (
        <div className="space-y-2 p-3">
          {isOverrideLocked && (
            <p
              data-testid="dock-override-lock-message"
              role="status"
              className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2 py-1.5 text-[11px] font-medium text-nt-amber-ink"
            >
              {APPOINTED_SERVICE_POINT_LOCK_MESSAGE}
            </p>
          )}

          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              data-testid="service-point-auto"
              aria-pressed={selectedProviderId === null}
              disabled={isOverrideLocked}
              onClick={() => onSelectProvider(null)}
              className={cn(
                'h-auto w-full flex-col items-stretch justify-start gap-0.5 whitespace-normal px-2.5 py-2 text-left text-xs',
                selectedProviderId === null
                  ? 'border-nt-brand bg-nt-brand-wash font-semibold text-nt-brand hover:bg-nt-brand-wash'
                  : 'border-nt-rule-strong bg-nt-well text-nt-ink hover:bg-nt-brand-wash'
              )}
            >
              <span className="block">{AUTO_BALANCE_LABEL}</span>
              <span className="mt-0.5 block text-[11px] font-normal text-nt-ink-muted">
                Nền tảng chọn Điểm phục vụ ít tải nhất.
              </span>
            </Button>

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
                    <Button
                      type="button"
                      variant="outline"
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
                        'h-auto w-full flex-col items-stretch justify-start gap-0 whitespace-normal px-2.5 py-2 text-left text-xs font-normal',
                        item.selected
                          ? 'border-nt-brand bg-nt-brand-wash'
                          : 'border-nt-rule-strong bg-nt-well',
                        item.selectable ? 'hover:bg-nt-brand-wash' : 'opacity-70'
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
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  );
});
