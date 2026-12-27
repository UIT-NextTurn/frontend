import { Users } from 'lucide-react';
import { useId } from 'react';

import { RadioCardGroup, RadioCardItem } from '@/components/ui/radio-card-group';

import type { ServicePointDirectoryItem, ServicePointSelectionMode } from './booking.schema';

export const POOLED_SERVICE_POINT_LABEL = 'Để cơ sở sắp xếp';
const POOLED_SERVICE_POINT_VALUE = 'pooled:auto';

export interface ServicePointDirectoryPickerProps {
  servicePointSelectionMode: ServicePointSelectionMode;
  servicePoints: readonly ServicePointDirectoryItem[];
  selectedServicePointId: string | null;
  disabled?: boolean;
  onSelectServicePoint: (servicePointId: string | null) => void;
}

/**
 * Step 1 Service Point picker placed before the date picker.
 * Hidden completely when `servicePointSelectionMode === 'NONE'`; under `OPTIONAL`,
 * defaults to pooled `Để cơ sở sắp xếp` (`null`).
 */
export function ServicePointDirectoryPicker({
  servicePointSelectionMode,
  servicePoints,
  selectedServicePointId,
  disabled = false,
  onSelectServicePoint,
}: ServicePointDirectoryPickerProps) {
  const headingId = useId();

  if (servicePointSelectionMode === 'NONE') {
    return null;
  }

  const groupValue = selectedServicePointId ?? POOLED_SERVICE_POINT_VALUE;

  return (
    <section aria-labelledby={headingId} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Users className="h-4 w-4 text-nt-tenant-brand-ink" strokeWidth={1.5} aria-hidden="true" />
        <h2 id={headingId} className="text-sm font-semibold text-nt-ink">
          Điểm phục vụ
        </h2>
      </div>
      <p className="text-xs text-nt-ink-muted">
        Chọn điểm phục vụ mong muốn hoặc để cơ sở tự sắp xếp theo khung giờ trống.
      </p>

      <RadioCardGroup
        aria-labelledby={headingId}
        value={groupValue}
        disabled={disabled}
        onValueChange={(nextValue) => {
          onSelectServicePoint(nextValue === POOLED_SERVICE_POINT_VALUE ? null : nextValue);
        }}
        className="grid gap-2 sm:grid-cols-2"
      >
        <RadioCardItem value={POOLED_SERVICE_POINT_VALUE} tone="tenant">
          <span className="flex flex-col items-start gap-0.5">
            <span className="text-sm font-semibold">{POOLED_SERVICE_POINT_LABEL}</span>
            <span className="text-xs text-nt-ink-muted">Tự động phân bổ khi đến lượt</span>
          </span>
        </RadioCardItem>

        {servicePoints.map((servicePoint) => (
          <RadioCardItem key={servicePoint.id} value={servicePoint.id} tone="tenant">
            <span className="flex flex-col items-start gap-0.5">
              <span className="text-sm font-semibold">{servicePoint.fullName}</span>
              <span className="font-mono text-xs text-nt-ink-subtle">{servicePoint.staffCode}</span>
            </span>
          </RadioCardItem>
        ))}
      </RadioCardGroup>
    </section>
  );
}
