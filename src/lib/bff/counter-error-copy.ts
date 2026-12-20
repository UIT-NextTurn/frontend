const SERVICE_POINT_PATTERN = /chuyên\s+viên/gi;
const RAW_ERROR_CODE_PATTERN = /\b[A-Z][A-Z0-9]*_\d{3}\b/g;

/**
 * Rewrites every case-insensitive backend `chuyên viên` reference into the
 * canonical Service Point label `Điểm phục vụ`.
 */
export function rewriteServicePointCopy(text: string): string {
  return text.replace(SERVICE_POINT_PATTERN, 'Điểm phục vụ');
}

/**
 * Rewrites all `chuyên viên` references in a backend field-error map so the
 * map can be bound directly to form fields.
 */
export function rewriteFieldErrorsServicePointCopy(
  fieldErrors: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!fieldErrors) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(fieldErrors).map(([field, message]) => [field, rewriteServicePointCopy(message)])
  );
}

/**
 * Rewrites Service Point copy and removes raw machine error-code tokens from
 * UI-facing error text.
 */
export function sanitizeCounterErrorText(text: string): string {
  return rewriteServicePointCopy(text)
    .replace(RAW_ERROR_CODE_PATTERN, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}
