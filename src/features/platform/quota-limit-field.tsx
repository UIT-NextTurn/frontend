'use client';

import { useState } from 'react';

import { cn } from '@/lib/utils';

export interface QuotaLimitFieldProps {
  id: string;
  label: string;
  value: number | string;
  onChange: (value: number | string) => void;
  allowUnlimited?: boolean;
  fallbackFiniteValue?: number;
  error?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Reusable quota limit input shared by `TenantQuotaDrawer` and
 * `TenantProvisioningModal`. Supports an optional "Không giới hạn" (`-1`)
 * toggle that remembers and restores the last positive finite value.
 */
export function QuotaLimitField({
  id,
  label,
  value,
  onChange,
  allowUnlimited = false,
  fallbackFiniteValue = 1,
  error,
  disabled = false,
  className,
}: QuotaLimitFieldProps) {
  const numericValue =
    typeof value === 'number' ? value : value === '' ? Number.NaN : Number(value);
  const isUnlimited = allowUnlimited && numericValue === -1;

  const [lastFinite, setLastFinite] = useState<number>(() =>
    Number.isFinite(numericValue) && numericValue > 0 ? numericValue : fallbackFiniteValue
  );

  const handleToggleUnlimited = (checked: boolean) => {
    if (checked) {
      if (Number.isFinite(numericValue) && numericValue > 0) {
        setLastFinite(numericValue);
      }
      onChange(-1);
    } else {
      const restored = lastFinite > 0 ? lastFinite : fallbackFiniteValue;
      onChange(restored);
    }
  };

  if (!allowUnlimited) {
    return (
      <div className={cn('space-y-1.5', className)}>
        <label htmlFor={id} className="block text-sm font-medium text-nt-ink">
          {label}
        </label>
        <input
          id={id}
          type="number"
          min={1}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          value={value}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === '') {
              onChange('');
              return;
            }
            onChange(Number(raw));
          }}
          className="font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-platform-accent/25 disabled:opacity-60"
        />
        {error ? (
          <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={cn('space-y-2 rounded-nt-control border border-nt-rule p-3.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-nt-ink">
          {label}
        </label>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
          <input
            type="checkbox"
            checked={isUnlimited}
            disabled={disabled}
            onChange={(event) => handleToggleUnlimited(event.target.checked)}
            aria-label={`Không giới hạn ${label}`}
          />
          <span>Không giới hạn</span>
        </label>
      </div>
      {isUnlimited ? (
        <p className="text-xs font-semibold text-nt-platform-accent">Không giới hạn</p>
      ) : (
        <input
          id={id}
          type="number"
          min={1}
          disabled={disabled}
          aria-invalid={error ? 'true' : undefined}
          value={value}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === '') {
              onChange('');
              return;
            }
            const parsed = Number(raw);
            if (Number.isFinite(parsed) && parsed > 0) {
              setLastFinite(parsed);
            }
            onChange(parsed);
          }}
          className="font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-platform-accent/25 disabled:opacity-60"
        />
      )}
      {error ? (
        <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
