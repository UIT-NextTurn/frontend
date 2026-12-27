'use client';

import { useCallback } from 'react';
import type { FieldErrors, FieldValues, SubmitErrorHandler } from 'react-hook-form';

import { useLiveAnnouncer } from '@/components/ui/live-announcer';

const FALLBACK_VALIDATION_SUMMARY = 'Vui lòng kiểm tra lại các trường thông tin chưa hợp lệ.';

/**
 * Extracts non-empty validation error messages from a `react-hook-form`
 * `FieldErrors` tree in field order while skipping DOM `ref` nodes.
 */
export function extractValidationMessages(errors: FieldErrors<FieldValues>): string[] {
  const messages: string[] = [];
  const visited = new WeakSet<object>();

  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') {
      return;
    }
    if (visited.has(node)) {
      return;
    }
    visited.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        visit(item);
      }
      return;
    }

    const record = node as Record<string, unknown>;
    if (typeof record.message === 'string') {
      const trimmed = record.message.trim();
      if (trimmed.length > 0) {
        messages.push(trimmed);
      }
      return;
    }

    for (const [key, value] of Object.entries(record)) {
      if (key === 'ref' || key === 'types') {
        continue;
      }
      visit(value);
    }
  };

  visit(errors);
  return messages;
}

/**
 * Formats a concise single-sentence screen reader summary containing the total
 * validation error count and the first invalid field message.
 */
export function formatValidationErrorSummary(errors: FieldErrors<FieldValues>): string | null {
  const messages = extractValidationMessages(errors);
  if (messages.length === 0) {
    return null;
  }

  return `Có ${messages.length} lỗi cần kiểm tra: ${messages[0]}`;
}

/**
 * Returns a `react-hook-form` `onInvalid` handler that announces a single
 * assertive validation summary through the root `LiveAnnouncerProvider`
 * (avoiding per-field `role="alert"` collisions and supporting repeated
 * identical submit announcements via the provider's repeat guard).
 */
export function useFormValidationAnnouncement<TFieldValues extends FieldValues = FieldValues>(
  onInvalid?: SubmitErrorHandler<TFieldValues>
): SubmitErrorHandler<TFieldValues> {
  const { announce } = useLiveAnnouncer();

  return useCallback<SubmitErrorHandler<TFieldValues>>(
    (errors, event) => {
      const summary = formatValidationErrorSummary(errors as FieldErrors<FieldValues>);
      if (summary) {
        announce(summary, 'assertive');
      } else if (Object.keys(errors).length > 0) {
        announce(FALLBACK_VALIDATION_SUMMARY, 'assertive');
      }
      onInvalid?.(errors, event);
    },
    [announce, onInvalid]
  );
}
