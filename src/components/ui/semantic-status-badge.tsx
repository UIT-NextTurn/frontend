import { cva } from 'class-variance-authority';
import {
  Activity,
  Ban,
  BellRing,
  CalendarCheck,
  Check,
  CheckCheck,
  CircleCheck,
  CircleSlash,
  CircleX,
  Clock,
  Footprints,
  Hourglass,
  OctagonAlert,
  OctagonX,
  Pause,
  Play,
  TriangleAlert,
  UserX,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export const semanticStatusLabels = {
  WAITING: 'Đang chờ',
  CALLING: 'Đang gọi',
  HOLDING: 'Đang giữ chỗ',
  PENDING_APPROVAL: 'Chờ phê duyệt',
  WARNING: 'Cảnh báo',
  SERVING: 'Đang phục vụ',
  ACTIVE: 'Hoạt động',
  AVAILABLE: 'Còn trống',
  SUCCESS: 'Thành công',
  COMPLETED: 'Hoàn thành',
  NO_SHOW: 'Vắng mặt',
  CANCELLED: 'Đã hủy',
  SUSPENDED: 'Tạm ngưng',
  REJECTED: 'Từ chối',
  CRITICAL: 'Vượt ngưỡng',
  FAILED: 'Thất bại',
  APPOINTMENT: 'Đặt hẹn',
  WALK_IN: 'Vãng lai',
} as const;

export type SemanticStatus = keyof typeof semanticStatusLabels;

type SemanticStatusTone =
  'waiting' | 'attention' | 'positive' | 'completed' | 'negative' | 'appointment' | 'walkIn';

const semanticStatusTones: Record<SemanticStatus, SemanticStatusTone> = {
  WAITING: 'waiting',
  CALLING: 'attention',
  HOLDING: 'attention',
  PENDING_APPROVAL: 'attention',
  WARNING: 'attention',
  SERVING: 'positive',
  ACTIVE: 'positive',
  AVAILABLE: 'positive',
  SUCCESS: 'positive',
  COMPLETED: 'completed',
  NO_SHOW: 'negative',
  CANCELLED: 'negative',
  SUSPENDED: 'negative',
  REJECTED: 'negative',
  CRITICAL: 'negative',
  FAILED: 'negative',
  APPOINTMENT: 'appointment',
  WALK_IN: 'walkIn',
};

const semanticStatusIcons: Record<SemanticStatus, LucideIcon> = {
  WAITING: Clock,
  CALLING: BellRing,
  HOLDING: Pause,
  PENDING_APPROVAL: Hourglass,
  WARNING: TriangleAlert,
  SERVING: Play,
  ACTIVE: Activity,
  AVAILABLE: CircleCheck,
  SUCCESS: Check,
  COMPLETED: CheckCheck,
  NO_SHOW: UserX,
  CANCELLED: CircleX,
  SUSPENDED: Ban,
  REJECTED: CircleSlash,
  CRITICAL: OctagonAlert,
  FAILED: OctagonX,
  APPOINTMENT: CalendarCheck,
  WALK_IN: Footprints,
};

export const semanticStatusBadgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-nt-control border px-2 py-0.5 text-xs font-semibold leading-[1.45] whitespace-nowrap',
  {
    variants: {
      tone: {
        waiting: 'border-nt-rule bg-nt-well text-nt-ink-muted',
        attention: 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink',
        positive:
          'border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink',
        completed: 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink',
        negative: 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink',
        appointment:
          'border-nt-status-appointment-bg bg-nt-status-appointment-bg text-nt-status-appointment-ink',
        walkIn: 'border-nt-rule-strong bg-nt-surface text-nt-ink-muted',
      },
    },
    defaultVariants: {
      tone: 'waiting',
    },
  }
);

export interface SemanticStatusBadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  status: SemanticStatus;
}

export function SemanticStatusBadge({ status, className, ...props }: SemanticStatusBadgeProps) {
  const Icon = semanticStatusIcons[status];

  return (
    <span
      data-status={status}
      className={cn(semanticStatusBadgeVariants({ tone: semanticStatusTones[status] }), className)}
      {...props}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{semanticStatusLabels[status]}</span>
    </span>
  );
}
