'use client';

import { Slot } from '@radix-ui/react-slot';
import { type ReactElement, type ReactNode, useId } from 'react';

import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

export interface FormFieldProps {
  /** Label text or node rendered inside `<Label htmlFor={controlId}>`. */
  label: ReactNode;
  /** Optional trailing content aligned on the right of the label row. */
  labelAction?: ReactNode;
  /** Optional explicit id for the form control; defaults to React `useId()`. */
  id?: string;
  /** Optional helper text linked to the control via `aria-describedby`. */
  hint?: ReactNode;
  /** Optional inline validation error linked via `aria-describedby` and `aria-invalid="true"`. */
  error?: string | null;
  /** Marks the control as invalid even when error text is rendered externally (e.g. alert banner). */
  invalid?: boolean;
  /** Optional external element id(s) to include in `aria-describedby` (e.g. a form-level alert). */
  externalDescribedBy?: string;
  /** Marks the control as required via `aria-required="true"`. */
  required?: boolean;
  /** Optional ARIA role on the inline error paragraph (omitted by default to avoid keystroke alert spam). */
  errorRole?: 'alert' | 'status';
  /** Optional `data-testid` applied to the inline error paragraph. */
  errorTestId?: string;
  /** Optional leading decorative addon (e.g. icon) rendered inside a `relative` wrapper around the control. */
  controlPrefix?: ReactNode;
  /** Optional extra content rendered below the control (e.g. non-error status notes). */
  afterControl?: ReactNode;
  /** Optional className for the outer field container. */
  className?: string;
  /** Optional className override for `<Label>`. */
  labelClassName?: string;
  /** Optional className override for the hint paragraph. */
  hintClassName?: string;
  /** Optional className override for the error paragraph. */
  errorClassName?: string;
  /** Single interactive form control (`Input`, `Select`, `Textarea`, etc.) wired through Radix `Slot`. */
  children: ReactElement;
}

/**
 * Accessible form field wrapper that wires deterministic `useId()` associations
 * for `htmlFor`, `aria-invalid`, `aria-required`, and `aria-describedby` onto
 * its single child control via `@radix-ui/react-slot`, preserving both
 * `react-hook-form` `register()` refs and controlled `useState` inputs.
 */
export function FormField({
  label,
  labelAction,
  id,
  hint,
  error,
  invalid = false,
  externalDescribedBy,
  required = false,
  errorRole,
  errorTestId,
  controlPrefix,
  afterControl,
  className,
  labelClassName,
  hintClassName,
  errorClassName,
  children,
}: FormFieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;

  const hasError = Boolean(error);
  const isInvalid = hasError || invalid;

  const describedByTokens: string[] = [];
  if (hasError) {
    describedByTokens.push(errorId);
  }
  if (externalDescribedBy) {
    describedByTokens.push(externalDescribedBy);
  }
  if (hint) {
    describedByTokens.push(hintId);
  }
  const ariaDescribedBy = describedByTokens.length > 0 ? describedByTokens.join(' ') : undefined;

  const slotControl = (
    <Slot
      id={controlId}
      aria-invalid={isInvalid ? true : undefined}
      aria-required={required ? true : undefined}
      aria-describedby={ariaDescribedBy}
    >
      {children}
    </Slot>
  );

  return (
    <div className={cn('space-y-1.5', className)}>
      {labelAction ? (
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={controlId} className={labelClassName}>
            {label}
          </Label>
          {labelAction}
        </div>
      ) : (
        <Label htmlFor={controlId} className={cn('block', labelClassName)}>
          {label}
        </Label>
      )}

      {controlPrefix ? (
        <div className="relative">
          {controlPrefix}
          {slotControl}
        </div>
      ) : (
        slotControl
      )}

      {hint ? (
        <p id={hintId} className={cn('text-xs text-nt-ink-subtle', hintClassName)}>
          {hint}
        </p>
      ) : null}

      {hasError ? (
        <p
          id={errorId}
          role={errorRole}
          data-testid={errorTestId}
          className={cn('text-xs font-medium text-nt-crimson-ink', errorClassName)}
        >
          {error}
        </p>
      ) : null}

      {afterControl}
    </div>
  );
}
