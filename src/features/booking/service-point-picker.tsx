import { Users } from 'lucide-react';
import { useId } from 'react';

import { cn } from '@/lib/utils';

import type { SpecialistDirectoryItem, SpecialistSelectionMode } from './booking.schema';

export const POOLED_SERVICE_POINT_LABEL = 'Để cơ sở sắp xếp';

export interface ServicePointDirectoryPickerProps {
  specialistSelectionMode: SpecialistSelectionMode;
  specialists: readonly SpecialistDirectoryItem[];
  selectedServicePointId: string | null;
  disabled?: boolean;
  onSelectServicePoint: (servicePointId: string | null) => void;
}

/**
 * Step 1 Service Point picker placed before the date picker.
 * Hidden completely when `specialistSelectionMode === 'NONE'`; under `OPTIONAL`,
 * defaults to pooled `Để cơ sở sắp xếp` (`null`).
 */
export function ServicePointDirectoryPicker({
  specialistSelectionMode,
  specialists,
  selectedServicePointId,
  disabled = false,
  onSelectServicePoint,
}: ServicePointDirectoryPickerProps) {
  const headingId = useId();

  if (specialistSelectionMode === 'NONE') {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-nt-tenant-brand" strokeWidth={1.5} aria-hidden="true" />
        <h2 id={headingId} className="text-sm font-semibold text-nt-ink">
          Điểm phục vụ
        </h2>
      </div>
      <p className="text-xs text-nt-ink-muted">
        Chọn điểm phục vụ mong muốn hoặc để cơ sở tự sắp xếp theo khung giờ trống.
      </p>

      <div role="radiogroup" aria-labelledby={headingId} className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          role="radio"
          aria-checked={selectedServicePointId === null}
          disabled={disabled}
          onClick={() => onSelectServicePoint(null)}
          className={cn(
            'flex min-h-[48px] w-full flex-col items-start justify-center rounded-nt-control border px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 disabled:cursor-not-allowed disabled:opacity-60',
            selectedServicePointId === null
              ? 'border-nt-tenant-brand bg-nt-brand-wash text-nt-ink'
              : 'border-nt-rule-strong bg-nt-customer-card text-nt-ink hover:border-nt-rule-strong'
          )}
        >
          <span className="text-sm font-semibold">{POOLED_SERVICE_POINT_LABEL}</span>
          <span className="text-xs text-nt-ink-muted">Tự động phân bổ khi đến lượt</span>
        </button>

        {specialists.map((specialist) => {
          const isSelected = selectedServicePointId === specialist.id;
          return (
            <button
              key={specialist.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              onClick={() => onSelectServicePoint(specialist.id)}
              className={cn(
                'flex min-h-[48px] w-full flex-col items-start justify-center rounded-nt-control border px-3.5 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-tenant-brand/25 disabled:cursor-not-allowed disabled:opacity-60',
                isSelected
                  ? 'border-nt-tenant-brand bg-nt-brand-wash text-nt-ink'
                  : 'border-nt-rule-strong bg-nt-customer-card text-nt-ink hover:border-nt-rule-strong'
              )}
            >
              <span className="text-sm font-semibold">{specialist.fullName}</span>
              <span className="font-mono text-xs text-nt-ink-subtle">{specialist.staffCode}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
