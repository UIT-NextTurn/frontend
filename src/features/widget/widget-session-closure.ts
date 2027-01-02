const closureTokensByTenant = new Map<string, string>();
const lookupAttestationsByTenant = new Map<string, Map<string, string>>();
const bookingContactTokensByTenant = new Map<string, string>();

/**
 * Stores an in-memory Widget closure token strictly inside a module-private
 * JavaScript Map without touching browser storage or global window state.
 */
export function setWidgetClosureToken(tenantSlug: string, token: string | null): void {
  const trimmed = token?.trim();
  if (!trimmed) {
    closureTokensByTenant.delete(tenantSlug);
    return;
  }

  closureTokensByTenant.set(tenantSlug, trimmed);
}

/**
 * Reads the in-memory Widget closure token for a Tenant when cookies are blocked.
 */
export function getWidgetClosureToken(tenantSlug: string): string | null {
  return closureTokensByTenant.get(tenantSlug) ?? null;
}

/**
 * Stores an in-memory lookup attestation token scoped to `(tenantSlug, appointmentCode)`
 * for cookie-blocked confirmation, QR reveal, cancel, and reschedule calls.
 */
export function setWidgetLookupAttestation(
  tenantSlug: string,
  appointmentCode: string,
  token: string | null
): void {
  const trimmed = token?.trim();
  if (!trimmed) {
    lookupAttestationsByTenant.get(tenantSlug)?.delete(appointmentCode);
    return;
  }

  let tenantMap = lookupAttestationsByTenant.get(tenantSlug);
  if (!tenantMap) {
    tenantMap = new Map<string, string>();
    lookupAttestationsByTenant.set(tenantSlug, tenantMap);
  }
  tenantMap.set(appointmentCode, trimmed);
}

/**
 * Reads an in-memory lookup attestation token for `(tenantSlug, appointmentCode)`.
 */
export function getWidgetLookupAttestation(
  tenantSlug: string,
  appointmentCode: string
): string | null {
  return lookupAttestationsByTenant.get(tenantSlug)?.get(appointmentCode) ?? null;
}

/**
 * Stores an in-memory delegated `nt_booking_contact` assertion token for a
 * Tenant when third-party cookies are dropped or blocked inside an `<iframe>`.
 */
export function setWidgetBookingContactToken(tenantSlug: string, token: string | null): void {
  const trimmed = token?.trim();
  if (!trimmed) {
    bookingContactTokensByTenant.delete(tenantSlug);
    return;
  }

  bookingContactTokensByTenant.set(tenantSlug, trimmed);
}

/**
 * Reads the in-memory delegated `nt_booking_contact` assertion token for a Tenant.
 */
export function getWidgetBookingContactToken(tenantSlug: string): string | null {
  return bookingContactTokensByTenant.get(tenantSlug) ?? null;
}

/**
 * Clears the in-memory Widget closure token, lookup attestations, and delegated
 * booking-contact token for a Tenant.
 */
export function clearWidgetClosureToken(tenantSlug: string): void {
  closureTokensByTenant.delete(tenantSlug);
  lookupAttestationsByTenant.delete(tenantSlug);
  bookingContactTokensByTenant.delete(tenantSlug);
}
