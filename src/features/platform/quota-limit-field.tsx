'use client';

import { type Ref, useState } from 'react';

import { FormField } from '@/components/ui/form-field';
import { Label } from '@/components/ui/label';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

export interface QuotaLimitFieldProps {
  ref?: Ref<HTMLInputElement>;
  id: string;
  label: string;
  value: number | string;
  onChange: (value: number | string) => void;
  onBlur?: () => void;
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
  ref,
  id,
  label,
  value,
  onChange,
  onBlur,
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
      <FormField
        id={id}
        label={label}
        required
        error={error}
        className={className}
        labelClassName="text-sm font-medium"
      >
        <input
          ref={ref}
          type="number"
          min={1}
          disabled={disabled}
          value={value}
          onBlur={onBlur}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === '') {
              onChange('');
              return;
            }
            onChange(Number(raw));
          }}
          className={cn(
            'font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink aria-[invalid=true]:border-nt-crimson-ink aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger disabled:opacity-60',
            focusRing('platform')
          )}
        />
      </FormField>
    );
  }

  const errorId = `${id}-error`;

  const unlimitedToggle = (
    <label className="inline-flex items-center gap-2 text-xs font-medium text-nt-ink-muted">
      <input
        ref={isUnlimited ? ref : undefined}
        type="checkbox"
        checked={isUnlimited}
        disabled={disabled}
        aria-invalid={isUnlimited && error ? true : undefined}
        aria-describedby={isUnlimited && error ? errorId : undefined}
        onChange={(event) => handleToggleUnlimited(event.target.checked)}
        aria-label={`Không giới hạn ${label}`}
      />
      <span>Không giới hạn</span>
    </label>
  );

  return (
    <fieldset
      aria-describedby={isUnlimited && error ? errorId : undefined}
      className={cn('space-y-2 rounded-nt-control border border-nt-rule p-3.5', className)}
    >
      {isUnlimited ? (
        <legend className="float-left text-sm font-medium leading-[1.45] text-nt-ink">
          {label}
        </legend>
      ) : (
        <Label htmlFor={id} className="float-left text-sm font-medium">
          {label}
        </Label>
      )}
      <div className="flex items-center justify-end">{unlimitedToggle}</div>
      {isUnlimited ? (
        <p className="clear-both text-xs font-semibold text-nt-platform-accent">Không giới hạn</p>
      ) : (
        <input
          ref={ref}
          id={id}
          type="number"
          min={1}
          disabled={disabled}
          aria-required="true"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={value}
          onBlur={onBlur}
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
          className={cn(
            'clear-both font-tabular min-h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink aria-[invalid=true]:border-nt-crimson-ink aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger disabled:opacity-60',
            focusRing('platform')
          )}
        />
      )}
      {error ? (
        <p id={errorId} className="text-xs font-medium text-nt-crimson-ink">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
