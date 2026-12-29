const SLOT_CONFLICT_ERROR_CODES: ReadonlySet<string> = new Set(['APPT_002', 'CAL_014', 'CAL_013']);

const MISSING_OR_INVALID_HOLD_ERROR_CODES: ReadonlySet<string> = new Set([
  'CAL_013',
  'CAL_015',
  'CAL_016',
  'APPT_010',
  'APPT_011',
]);

/**
 * Matches explicit slot-unavailability error codes (`APPT_002`, `CAL_014`,
 * `CAL_013`) so unrelated HTTP 409 errors such as `APPT_008` are not
 * misclassified as slot conflicts.
 */
export function isSlotConflictError(error: { errorCode?: string }): boolean {
  return typeof error.errorCode === 'string' && SLOT_CONFLICT_ERROR_CODES.has(error.errorCode);
}

/**
 * Matches error codes indicating a held slot was deleted or its hold token is
 * expired/invalid during hold release (`CAL_013`, `CAL_015`, `CAL_016`,
 * `APPT_010`, `APPT_011`).
 */
export function isMissingOrInvalidHoldError(error: { errorCode?: string }): boolean {
  return (
    typeof error.errorCode === 'string' && MISSING_OR_INVALID_HOLD_ERROR_CODES.has(error.errorCode)
  );
}
