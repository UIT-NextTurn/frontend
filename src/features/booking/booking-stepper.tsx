import { Check } from 'lucide-react';

import { cn } from '@/lib/utils';

export type BookingStepNumber = 1 | 2 | 3;

export interface BookingStepperProps {
  currentStep: BookingStepNumber;
  hasHold?: boolean;
}

const BOOKING_STEPS: ReadonlyArray<{ step: BookingStepNumber; label: string }> = [
  { step: 1, label: 'Dịch vụ & điểm phục vụ' },
  { step: 2, label: 'Chọn khung giờ' },
  { step: 3, label: 'Thông tin liên hệ' },
];

/**
 * Reusable 3-step progress indicator for Customer Appointment booking.
 * Contains zero web-only chrome so `/<tenantSlug>/widget` can mount it directly.
 */
export function BookingStepper({ currentStep, hasHold = false }: BookingStepperProps) {
  return (
    <nav aria-label="Các bước đặt lịch hẹn" className="w-full">
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {BOOKING_STEPS.map(({ step, label }) => {
          const isCurrent = currentStep === step;
          const isDone = currentStep > step || (step === 2 && hasHold && currentStep === 3);

          return (
            <li
              key={step}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex min-h-[44px] items-center gap-2 rounded-nt-pane border px-2.5 py-2 text-xs font-semibold leading-[1.35]',
                isCurrent
                  ? 'border-nt-tenant-brand-border bg-nt-tenant-brand-wash text-nt-ink forced-colors:border-2'
                  : isDone
                    ? 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
                    : 'border-nt-rule bg-nt-customer-card text-nt-ink-muted'
              )}
            >
              <span
                className={cn(
                  'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-tabular text-[11px] font-bold',
                  isCurrent
                    ? 'bg-nt-tenant-brand text-nt-tenant-brand-contrast'
                    : isDone
                      ? 'bg-nt-moss-ink text-nt-on-brand'
                      : 'bg-nt-well text-nt-ink-muted'
                )}
              >
                {isDone ? <Check className="h-3 w-3" aria-hidden="true" /> : step}
              </span>
              <span className="min-w-0 break-words">{label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
