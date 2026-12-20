'use client';

import {
  OVERTIME_SEVERITY_LABELS,
  OVERTIME_SEVERITY_TONES,
  formatServeMinutes,
  normalizeSeverity,
} from '@/features/tenant-admin/overview/overview-model';
import type { CounterOvertimeAlert } from '@/features/tenant-admin/overview/overview.schema';
import { BADGE_CLASSNAME } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { cn } from '@/lib/utils';

function OvertimeSeverityBadge({ severity }: { severity: string | null | undefined }) {
  const normalized = normalizeSeverity(severity);
  return (
    <span
      data-overtime-severity={normalized}
      className={cn(BADGE_CLASSNAME, OVERTIME_SEVERITY_TONES[normalized])}
    >
      {OVERTIME_SEVERITY_LABELS[normalized]}
    </span>
  );
}

export function OvertimeAlertCard({ alert }: { alert: CounterOvertimeAlert }) {
  const counterLabel = alert.counterLabel?.trim() || '—';
  const providerName = alert.providerName?.trim() || '—';
  const serviceName = alert.serviceName?.trim() || '—';
  const ticketCode = alert.lastTicketCode?.trim() || '—';

  return (
    <article
      aria-label={`Cảnh báo vượt định mức tại quầy: ${counterLabel !== '—' ? counterLabel : providerName}`}
      className="rounded-nt-control border border-nt-rule bg-nt-paper p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-nt-ink">Cảnh báo vượt định mức</h3>
        <OvertimeSeverityBadge severity={alert.severity} />
      </div>
      <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-nt-ink-muted">Quầy phục vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{counterLabel}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Điểm phục vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{providerName}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Dịch vụ</dt>
          <dd className="mt-0.5 font-semibold text-nt-ink">{serviceName}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Vượt định mức liên tiếp</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {alert.consecutiveOvertimeCount} vé
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Vé gần nhất</dt>
          <dd className="mt-0.5 font-mono font-semibold text-nt-ink">{ticketCode}</dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Thời gian thực tế</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.lastActualMinutes)}
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Thời lượng chuẩn</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.standardDurationMinutes)}
          </dd>
        </div>
        <div>
          <dt className="text-nt-ink-muted">Ngưỡng vượt định mức</dt>
          <dd className="font-tabular mt-0.5 font-semibold text-nt-ink">
            {formatServeMinutes(alert.thresholdMinutes)}
          </dd>
        </div>
      </dl>
    </article>
  );
}
