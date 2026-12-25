'use client';

import { ArrowRight, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { Button } from '@/components/ui/button';
import { BADGE_CLASSNAME } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { cn } from '@/lib/utils';

import type { SetupReadinessResult } from './use-setup-readiness';

export interface SetupChecklistPaneProps {
  tenantSlug: string;
  readiness: SetupReadinessResult;
}

/**
 * Compact 4-step onboarding checklist rendered above the KPI ledger on
 * `/<tenantSlug>/tenant` when setup is incomplete. Automatically hides once all
 * four prerequisites exist or if readiness checks fail to load.
 */
export function SetupChecklistPane({ tenantSlug, readiness }: SetupChecklistPaneProps) {
  const [collapsed, setCollapsed] = useState(false);

  if (
    readiness.isLoading ||
    readiness.isError ||
    readiness.isAllComplete ||
    readiness.steps.length === 0
  ) {
    return null;
  }

  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;
  const progressPercent = Math.round((readiness.completedCount / readiness.totalSteps) * 100);

  return (
    <ArchitecturalPane
      aria-labelledby="setup-checklist-heading"
      data-setup-checklist="active"
      className="border-nt-brand-border"
    >
      <ArchitecturalPaneHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ArchitecturalPaneTitle id="setup-checklist-heading">
              Thiết lập cơ sở để bắt đầu tiếp đón
            </ArchitecturalPaneTitle>
            <span
              data-setup-progress={`${readiness.completedCount}/${readiness.totalSteps}`}
              className={cn(
                BADGE_CLASSNAME,
                'border-nt-brand-border bg-nt-brand-wash text-nt-brand font-tabular'
              )}
            >
              {readiness.completedCount}/{readiness.totalSteps} bước hoàn tất
            </span>
          </div>
          <ArchitecturalPaneDescription>
            Hoàn thành 4 bước cốt lõi dưới đây để khách hàng có thể đặt hẹn và quét mã nhận số thứ
            tự.
          </ArchitecturalPaneDescription>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={!collapsed}
          aria-controls={!collapsed ? 'setup-checklist-steps' : undefined}
          onClick={() => setCollapsed((prev) => !prev)}
          className="min-h-[36px] self-start px-3 text-xs sm:self-center"
        >
          {collapsed ? (
            <>
              <span>Mở rộng</span>
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </>
          ) : (
            <>
              <span>Thu gọn</span>
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </>
          )}
        </Button>
      </ArchitecturalPaneHeader>

      {!collapsed && (
        <ArchitecturalPaneContent id="setup-checklist-steps" className="space-y-4">
          <div
            role="progressbar"
            aria-label="Tiến độ thiết lập cơ sở"
            aria-valuemin={0}
            aria-valuemax={readiness.totalSteps}
            aria-valuenow={readiness.completedCount}
            className="h-1.5 w-full overflow-hidden rounded-full bg-nt-well"
          >
            <div
              className="h-full rounded-full bg-nt-brand transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <ol className="grid gap-2.5 lg:grid-cols-2">
            {readiness.steps.map((step) => {
              const isNext = step.id === readiness.nextStepId;
              const href = `${base}/${step.path}`;

              return (
                <li
                  key={step.id}
                  data-setup-step={step.id}
                  data-setup-step-state={step.completed ? 'completed' : isNext ? 'next' : 'pending'}
                  className={cn(
                    'flex flex-col justify-between gap-3 rounded-nt-control border p-3.5 transition-colors sm:flex-row sm:items-center',
                    step.completed
                      ? 'border-nt-moss-border bg-nt-moss-wash/50'
                      : isNext
                        ? 'border-nt-brand-border bg-nt-brand-wash/45'
                        : 'border-nt-rule bg-nt-paper/60'
                  )}
                >
                  <div className="flex items-start gap-3">
                    {step.completed ? (
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-nt-moss-ink"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'font-tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                          isNext
                            ? 'border-nt-brand bg-nt-brand text-nt-on-brand'
                            : 'border-nt-rule-strong bg-nt-surface text-nt-ink-muted'
                        )}
                      >
                        {step.order}
                      </span>
                    )}

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-nt-ink">
                          Bước {step.order}: {step.title}
                        </p>
                        {step.completed ? (
                          <span
                            className={cn(
                              BADGE_CLASSNAME,
                              'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
                            )}
                          >
                            Hoàn tất
                          </span>
                        ) : isNext ? (
                          <span
                            className={cn(
                              BADGE_CLASSNAME,
                              'border-nt-brand-border bg-nt-brand-wash text-nt-brand'
                            )}
                          >
                            Bước tiếp theo
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs leading-relaxed text-nt-ink-muted">
                        {step.description}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 pl-8 sm:pl-0">
                    {step.completed ? (
                      <Link
                        href={href}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-nt-moss-ink hover:underline"
                      >
                        <span>Xem lại</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    ) : (
                      <Button
                        asChild
                        size="sm"
                        variant={isNext ? 'default' : 'secondary'}
                        className="min-h-[36px] px-3 text-xs"
                      >
                        <Link href={href}>
                          <span>{step.actionLabel}</span>
                          <ArrowRight
                            className="h-3.5 w-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </Link>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </ArchitecturalPaneContent>
      )}
    </ArchitecturalPane>
  );
}
