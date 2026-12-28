'use client';

import { CircleExclamationPoint } from 'lucide-react';
import { type ComponentProps, useId } from 'react';
import type { FieldErrors, FieldValues } from 'react-hook-form';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { extractValidationMessages } from '@/components/ui/use-form-validation-announcement';

export interface FormErrorSummaryProps {
  /** `react-hook-form` `formState.errors` map. */
  errors: FieldErrors<FieldValues>;
  /** Controls visibility (pass `formState.isSubmitted` to show only after submit). Defaults to `true`. */
  show?: boolean;
  /** Optional heading override. */
  title?: string;
  /** Optional guidance text override. */
  description?: string;
  /** When true, lists extracted error messages inside the banner. Defaults to `false` to avoid duplicating inline field text. */
  showMessages?: boolean;
  /** ARIA role passed to `Alert`. Defaults to `'region'` so assertive announcements stay centralized in `LiveAnnouncerProvider`. */
  role?: ComponentProps<'div'>['role'];
  className?: string;
}

/**
 * Reusable client validation summary banner built on `Alert` (`variant="destructive"`).
 * Pair with `useFormValidationAnnouncement` so screen readers receive one concise
 * assertive announcement through the root `LiveAnnouncerProvider` without duplicate live regions.
 */
export function FormErrorSummary({
  errors,
  show = true,
  title,
  description = 'Vui lòng kiểm tra và chỉnh sửa các trường được đánh dấu bên dưới trước khi gửi lại.',
  showMessages = false,
  role = 'region',
  className,
}: FormErrorSummaryProps) {
  const titleId = useId();
  const messages = extractValidationMessages(errors);

  if (!show || messages.length === 0) {
    return null;
  }

  return (
    <Alert variant="destructive" role={role} aria-labelledby={titleId} className={className}>
      <CircleExclamationPoint className="h-4 w-4" aria-hidden="true" />
      <AlertTitle id={titleId}>{title ?? `Có ${messages.length} lỗi cần kiểm tra`}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        {showMessages ? (
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            {messages.map((message, index) => (
              <li key={`${index}-${message}`}>{message}</li>
            ))}
          </ul>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}
