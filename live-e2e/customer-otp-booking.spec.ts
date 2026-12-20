import { expect, test } from '@playwright/test';

import {
  analyzeProviderAwareSlots,
  buildLiveSearchDates,
  extractEnvelopeData,
  extractListFromEnvelope,
  filterSlotsForServicePoint,
  findProviderSlotPair,
  parseLiveTimeSlots,
  type LiveTimeSlot,
} from '../src/lib/acceptance/live-booking';
import {
  LIVE_E2E_OPT_IN_REASON,
  buildMissingServicePointContractReason,
  evaluateCustomerBookingGateReasons,
  evaluateCustomerOtpIssueGateReasons,
  evaluateCustomerVerifyGate,
  isLiveE2eEnabled,
  readBackendErrorCode,
} from '../src/lib/acceptance/live-gates';
import {
  fetchBackendJson,
  getLiveBackendOrigin,
  getLiveCustomerName,
  getLiveCustomerPhone,
  getLiveEmail,
  getLiveGateState,
  getLiveOtpCode,
  getLiveServiceId,
  getLiveTenantCode,
} from './support/live-staging';

const DEFAULT_SEARCH_DAYS = 14;

interface LiveBookingPolicy {
  minLeadTimeHours: number;
  maxAdvanceBookingDays: number;
  specialistSelectionMode: string | null;
}

interface LiveServiceOption {
  id: string;
  serviceCode: string;
  serviceName: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function tenantHeaders(tenantCode: string): Record<string, string> {
  return {
    Accept: 'application/json',
    'X-Tenant-Code': tenantCode,
  };
}

function todayUtcIso(now: Date = new Date()): string {
  const year = String(now.getUTCFullYear()).padStart(4, '0');
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readSearchDays(): number {
  const parsed = Number(process.env.NEXTTURN_LIVE_BOOKING_SEARCH_DAYS ?? '');
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_SEARCH_DAYS;
  }
  return Math.min(Math.floor(parsed), 30);
}

function readBookingPolicy(payload: unknown): LiveBookingPolicy {
  const data = extractEnvelopeData(payload);
  if (!isRecord(data)) {
    return {
      minLeadTimeHours: 0,
      maxAdvanceBookingDays: 30,
      specialistSelectionMode: null,
    };
  }

  return {
    minLeadTimeHours:
      typeof data.minLeadTimeHours === 'number' && Number.isFinite(data.minLeadTimeHours)
        ? data.minLeadTimeHours
        : 0,
    maxAdvanceBookingDays:
      typeof data.maxAdvanceBookingDays === 'number' && Number.isFinite(data.maxAdvanceBookingDays)
        ? data.maxAdvanceBookingDays
        : 30,
    specialistSelectionMode:
      typeof data.specialistSelectionMode === 'string' ? data.specialistSelectionMode : null,
  };
}

function readServices(payload: unknown): LiveServiceOption[] {
  const services: LiveServiceOption[] = [];
  for (const entry of extractListFromEnvelope(payload)) {
    if (!isRecord(entry)) {
      continue;
    }
    const id = readStringField(entry, 'id');
    if (!id) {
      continue;
    }
    services.push({
      id,
      serviceCode: readStringField(entry, 'serviceCode') ?? '',
      serviceName: readStringField(entry, 'serviceName') ?? '',
    });
  }
  return services;
}

function describeBackendFailure(status: number, payload: unknown): string {
  const errorCode = readBackendErrorCode(payload);
  const message = isRecord(payload) && typeof payload.message === 'string' ? payload.message : '';
  const parts = [`HTTP ${status}`];
  if (errorCode) {
    parts.push(errorCode);
  }
  if (message) {
    parts.push(message);
  }
  return parts.join(' ');
}

async function holdLiveSlot(
  backendOrigin: string,
  tenantCode: string,
  slotId: string
): Promise<{ status: number; holdingToken: string | null; payload: unknown }> {
  const { response, payload } = await fetchBackendJson(
    backendOrigin,
    `/api/v1/public/appointments/slots/${encodeURIComponent(slotId)}/hold`,
    {
      method: 'POST',
      headers: {
        ...tenantHeaders(tenantCode),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ holdingMinutes: 10 }),
    }
  );
  const data = extractEnvelopeData(payload);
  const holdingToken = isRecord(data) ? readStringField(data, 'holdingToken') : null;
  return { status: response.status, holdingToken, payload };
}

async function resolveLiveServiceId(
  backendOrigin: string,
  tenantCode: string
): Promise<{ serviceId: string | null; reason: string | null }> {
  const configuredServiceId = getLiveServiceId();
  if (configuredServiceId) {
    return { serviceId: configuredServiceId, reason: null };
  }

  const { response, payload } = await fetchBackendJson(
    backendOrigin,
    '/api/v1/public/services?size=20&status=ACTIVE',
    { method: 'GET', headers: tenantHeaders(tenantCode) }
  );
  if (!response.ok) {
    return {
      serviceId: null,
      reason: `Could not list live Services for tenant ${tenantCode}: ${describeBackendFailure(response.status, payload)}.`,
    };
  }

  const services = readServices(payload);
  const firstService = services[0];
  if (!firstService) {
    return {
      serviceId: null,
      reason: `Live fixture gap: tenant ${tenantCode} on nextturn-dev has no ACTIVE Service; create a Service, Shift Schedule, and two available Time Slots before running the live booking spec.`,
    };
  }

  return { serviceId: firstService.id, reason: null };
}

async function fetchLiveSlots(
  backendOrigin: string,
  tenantCode: string,
  serviceId: string,
  appointmentDate: string
): Promise<{ status: number; slots: LiveTimeSlot[]; payload: unknown }> {
  const query = new URLSearchParams({
    tenantCode,
    serviceId,
    appointmentDate,
  });
  const { response, payload } = await fetchBackendJson(
    backendOrigin,
    `/api/v1/public/appointments/slots?${query.toString()}`,
    { method: 'GET', headers: tenantHeaders(tenantCode) }
  );
  return {
    status: response.status,
    slots: response.ok ? parseLiveTimeSlots(payload) : [],
    payload,
  };
}

test.describe('Live nextturn-dev Customer Email OTP and Service Point-first Appointment', () => {
  test.beforeEach(() => {
    test.skip(!isLiveE2eEnabled(), LIVE_E2E_OPT_IN_REASON);
  });

  test('dispatches a Customer Email OTP through nextturn-dev', async () => {
    const gateState = await getLiveGateState();
    const email = getLiveEmail();
    const reasons = evaluateCustomerOtpIssueGateReasons({
      env: process.env,
      preflight: gateState.preflight,
      backendCapability: gateState.backendCapability,
      email,
    });
    if (reasons.length > 0) {
      test.skip(true, reasons.join(' '));
    }

    const backendOrigin = getLiveBackendOrigin();
    const tenantCode = getLiveTenantCode();
    const { response, payload } = await fetchBackendJson(
      backendOrigin,
      '/api/v1/auth/customer/otp/send',
      {
        method: 'POST',
        headers: {
          ...tenantHeaders(tenantCode),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      }
    );

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      test.skip(
        true,
        `Customer Email OTP send returned 429 (cooldown/rate limit${retryAfter ? `, Retry-After: ${retryAfter}` : ''}). Wait for the cooldown and rerun the live OTP spec.`
      );
    }

    expect(
      response.status,
      `Customer Email OTP send failed: ${describeBackendFailure(response.status, payload)}`
    ).toBe(200);
    expect(isRecord(payload) && payload.success === true).toBe(true);
    const data = extractEnvelopeData(payload);
    expect(data, 'OTP send response must include OTP metadata').toBeTruthy();
    if (isRecord(data)) {
      const reportedEmail = readStringField(data, 'email') ?? readStringField(data, 'contact');
      if (reportedEmail) {
        expect(reportedEmail.toLowerCase()).toBe(email.trim().toLowerCase());
      }
      expect(data).not.toHaveProperty('otp');
      expect(data).not.toHaveProperty('code');
    }
  });

  test('verifies OTP, filters availableServicePointIds[], creates an Appointment, and preserves its Service Point on reschedule', async () => {
    const gateState = await getLiveGateState();
    const email = getLiveEmail();
    const otpCode = getLiveOtpCode();
    const customerPhone = getLiveCustomerPhone();
    const reasons = evaluateCustomerBookingGateReasons({
      env: process.env,
      preflight: gateState.preflight,
      backendCapability: gateState.backendCapability,
      email,
      otpCode,
      customerPhone,
    });
    if (reasons.length > 0) {
      test.skip(true, reasons.join(' '));
    }

    const backendOrigin = getLiveBackendOrigin();
    const tenantCode = getLiveTenantCode();

    const serviceResolution = await resolveLiveServiceId(backendOrigin, tenantCode);
    if (!serviceResolution.serviceId) {
      test.skip(true, serviceResolution.reason ?? 'No live Service is available.');
    }
    const serviceId = serviceResolution.serviceId;
    if (!serviceId) {
      throw new Error('Live Service id was not resolved.');
    }

    const settingsResult = await fetchBackendJson(
      backendOrigin,
      `/api/v1/public/calendar/settings?tenantCode=${encodeURIComponent(tenantCode)}`,
      { method: 'GET', headers: tenantHeaders(tenantCode) }
    );
    if (!settingsResult.response.ok) {
      throw new Error(
        `Reading public calendar settings failed: ${describeBackendFailure(
          settingsResult.response.status,
          settingsResult.payload
        )}`
      );
    }
    const bookingPolicy = readBookingPolicy(settingsResult.payload);
    if (
      bookingPolicy.specialistSelectionMode !== null &&
      bookingPolicy.specialistSelectionMode !== 'OPTIONAL'
    ) {
      test.skip(
        true,
        `Tenant ${tenantCode} specialistSelectionMode=${bookingPolicy.specialistSelectionMode}. Live Service Point-first Appointment verification requires specialistSelectionMode=OPTIONAL.`
      );
    }

    const searchDates = buildLiveSearchDates(
      todayUtcIso(),
      Math.min(bookingPolicy.maxAdvanceBookingDays, readSearchDays()),
      readSearchDays()
    );
    const allSlots: LiveTimeSlot[] = [];
    let providerPair: ReturnType<typeof findProviderSlotPair> = null;

    for (const date of searchDates) {
      const slotsResult = await fetchLiveSlots(backendOrigin, tenantCode, serviceId, date);
      if (slotsResult.status === 404) {
        continue;
      }
      if (slotsResult.status !== 200) {
        throw new Error(
          `Fetching Time Slots for ${date} failed: ${describeBackendFailure(
            slotsResult.status,
            slotsResult.payload
          )}`
        );
      }
      allSlots.push(...slotsResult.slots);
      providerPair = findProviderSlotPair(allSlots);
      if (providerPair) {
        break;
      }
    }

    if (allSlots.length === 0) {
      test.skip(
        true,
        `Live fixture gap: no Time Slots were returned for Service ${serviceId} in the next ${searchDates.length} days. Create a Shift Schedule with two available Time Slots for a Service Point and rerun.`
      );
    }

    const analysis = analyzeProviderAwareSlots(allSlots);
    if (!analysis.hasProviderField) {
      test.skip(true, buildMissingServicePointContractReason());
    }

    if (!providerPair) {
      test.skip(
        true,
        `Live fixture gap: Time Slots expose availableServicePointIds[] but no Service Point has two distinct available Time Slots for create and reschedule preservation (eligible slots: ${analysis.eligibleSlotCount}, Service Points: ${analysis.providerIds.join(', ') || 'none'}).`
      );
    }

    const pair = providerPair;
    if (!pair) {
      throw new Error('Provider-aware Time Slot pair was not resolved.');
    }

    const filteredForProvider = filterSlotsForServicePoint(allSlots, pair.servicePointId);
    expect(filteredForProvider.length).toBeGreaterThanOrEqual(2);
    expect(filteredForProvider.map((slot) => slot.id)).toContain(pair.firstSlot.id);
    expect(filteredForProvider.map((slot) => slot.id)).toContain(pair.secondSlot.id);
    for (const slot of filteredForProvider) {
      expect(slot.availableServicePointIds).toContain(pair.servicePointId);
    }
    const excludedSlot = allSlots.find(
      (slot) =>
        Array.isArray(slot.availableServicePointIds) &&
        !slot.availableServicePointIds.includes(pair.servicePointId)
    );
    if (excludedSlot) {
      expect(filteredForProvider.map((slot) => slot.id)).not.toContain(excludedSlot.id);
    }

    const verifyResult = await fetchBackendJson(backendOrigin, '/api/v1/auth/customer/otp/verify', {
      method: 'POST',
      headers: {
        ...tenantHeaders(tenantCode),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, otp: otpCode }),
    });
    const verifyGate = evaluateCustomerVerifyGate({
      status: verifyResult.response.status,
      payload: verifyResult.payload,
    });
    if (!verifyGate.ready) {
      test.skip(
        true,
        verifyGate.reason ?? 'Customer OTP verification did not satisfy the live Keycloak gate.'
      );
    }
    expect(verifyResult.response.status).toBe(200);

    let appointmentId: string | null = null;
    let appointmentCode: string | null = null;
    let primaryError: unknown = null;
    let hasPrimaryError = false;

    try {
      const firstHold = await holdLiveSlot(backendOrigin, tenantCode, pair.firstSlot.id);
      expect(
        firstHold.status,
        `Holding the first Time Slot failed: ${describeBackendFailure(
          firstHold.status,
          firstHold.payload
        )}`
      ).toBe(200);
      if (!firstHold.holdingToken) {
        throw new Error('First Time Slot hold response did not include holdingToken.');
      }

      const createResult = await fetchBackendJson(backendOrigin, '/api/v1/public/appointments', {
        method: 'POST',
        headers: {
          ...tenantHeaders(tenantCode),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slotId: pair.firstSlot.id,
          holdingToken: firstHold.holdingToken,
          customerName: getLiveCustomerName(),
          customerPhone,
          customerEmail: email,
          requestedProviderId: pair.servicePointId,
        }),
      });

      if (!createResult.response.ok) {
        const createErrorCode = readBackendErrorCode(createResult.payload);
        if (createErrorCode === 'APPT_016' || createErrorCode === 'APPT_017') {
          test.skip(
            true,
            `Backend provider-aware Time Slot gate rejected the selected Service Point (${describeBackendFailure(
              createResult.response.status,
              createResult.payload
            )}). Live Service Point-first Appointment creation waits on the complete backend contract.`
          );
        }
        throw new Error(
          `Creating the live Appointment failed: ${describeBackendFailure(
            createResult.response.status,
            createResult.payload
          )}`
        );
      }
      expect([200, 201]).toContain(createResult.response.status);

      const createdData = extractEnvelopeData(createResult.payload);
      if (!isRecord(createdData)) {
        throw new Error('Create Appointment response did not contain an appointment object.');
      }
      appointmentId = readStringField(createdData, 'id');
      appointmentCode = readStringField(createdData, 'appointmentCode');
      expect(
        readStringField(createdData, 'requestedProviderId'),
        'Created Appointment must preserve the requested Service Point'
      ).toBe(pair.servicePointId);
      expect(readStringField(createdData, 'slotId')).toBe(pair.firstSlot.id);

      if (!appointmentId && appointmentCode) {
        const lookup = await fetchBackendJson(
          backendOrigin,
          `/api/v1/public/appointments/lookup?tenantCode=${encodeURIComponent(
            tenantCode
          )}&appointmentCode=${encodeURIComponent(appointmentCode)}&customerPhone=${encodeURIComponent(
            customerPhone
          )}`,
          { method: 'GET', headers: tenantHeaders(tenantCode) }
        );
        const lookupData = extractEnvelopeData(lookup.payload);
        if (lookup.response.ok && isRecord(lookupData)) {
          appointmentId = readStringField(lookupData, 'id');
        }
      }
      if (!appointmentId) {
        throw new Error('Created Appointment did not expose an id for the reschedule request.');
      }

      const secondHold = await holdLiveSlot(backendOrigin, tenantCode, pair.secondSlot.id);
      expect(
        secondHold.status,
        `Holding the reschedule Time Slot failed: ${describeBackendFailure(
          secondHold.status,
          secondHold.payload
        )}`
      ).toBe(200);
      if (!secondHold.holdingToken) {
        throw new Error('Reschedule Time Slot hold response did not include holdingToken.');
      }

      const rescheduleResult = await fetchBackendJson(
        backendOrigin,
        `/api/v1/public/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
        {
          method: 'PUT',
          headers: {
            ...tenantHeaders(tenantCode),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            newSlotId: pair.secondSlot.id,
            holdingToken: secondHold.holdingToken,
            customerPhone,
          }),
        }
      );

      if (!rescheduleResult.response.ok) {
        const rescheduleErrorCode = readBackendErrorCode(rescheduleResult.payload);
        if (rescheduleErrorCode === 'APPT_016' || rescheduleErrorCode === 'APPT_017') {
          test.skip(
            true,
            `Backend reschedule preservation contract rejected the Service Point (${describeBackendFailure(
              rescheduleResult.response.status,
              rescheduleResult.payload
            )}). Live reschedule preservation waits on the provider-aware backend contract.`
          );
        }
        throw new Error(
          `Rescheduling the live Appointment failed: ${describeBackendFailure(
            rescheduleResult.response.status,
            rescheduleResult.payload
          )}`
        );
      }
      expect(rescheduleResult.response.status).toBe(200);

      const rescheduledData = extractEnvelopeData(rescheduleResult.payload);
      if (!isRecord(rescheduledData)) {
        throw new Error('Reschedule Appointment response did not contain an appointment object.');
      }
      expect(readStringField(rescheduledData, 'slotId')).toBe(pair.secondSlot.id);
      expect(
        readStringField(rescheduledData, 'requestedProviderId'),
        'Reschedule without provider fields must preserve the existing Service Point'
      ).toBe(pair.servicePointId);
      if (appointmentCode) {
        expect(readStringField(rescheduledData, 'appointmentCode')).toBe(appointmentCode);
      }
    } catch (error) {
      hasPrimaryError = true;
      primaryError = error;
      throw error;
    } finally {
      let cleanupError: string | null = null;
      if (!appointmentId && appointmentCode) {
        try {
          const cleanupLookup = await fetchBackendJson(
            backendOrigin,
            `/api/v1/public/appointments/lookup?tenantCode=${encodeURIComponent(
              tenantCode
            )}&appointmentCode=${encodeURIComponent(appointmentCode)}&customerPhone=${encodeURIComponent(
              customerPhone
            )}`,
            { method: 'GET', headers: tenantHeaders(tenantCode) }
          );
          const lookupData = extractEnvelopeData(cleanupLookup.payload);
          if (cleanupLookup.response.ok && isRecord(lookupData)) {
            appointmentId = readStringField(lookupData, 'id');
          } else {
            cleanupError = `Lookup for cleanup of ${appointmentCode} failed: ${describeBackendFailure(
              cleanupLookup.response.status,
              cleanupLookup.payload
            )}`;
          }
        } catch (error) {
          cleanupError = `Lookup for cleanup of ${appointmentCode} threw: ${
            error instanceof Error ? error.message : String(error)
          }`;
        }
      }

      if (appointmentId) {
        try {
          const cancelResult = await fetchBackendJson(
            backendOrigin,
            `/api/v1/public/appointments/${encodeURIComponent(appointmentId)}/cancel`,
            {
              method: 'POST',
              headers: {
                ...tenantHeaders(tenantCode),
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                customerPhone,
                cancellationReason: 'Live E2E cleanup after reschedule acceptance',
              }),
            }
          );
          if (!cancelResult.response.ok) {
            cleanupError = `Cancel cleanup for ${appointmentCode ?? appointmentId} failed: ${describeBackendFailure(
              cancelResult.response.status,
              cancelResult.payload
            )}`;
          }
        } catch (error) {
          cleanupError = `Cancel cleanup for ${appointmentCode ?? appointmentId} threw: ${
            error instanceof Error ? error.message : String(error)
          }`;
        }
      }

      if (cleanupError) {
        if (hasPrimaryError) {
          const primaryMessage =
            primaryError instanceof Error ? primaryError.message : String(primaryError);
          test.info().annotations.push({ type: 'cleanup-error', description: cleanupError });
          console.error(
            `[live-e2e] Cleanup failed after primary error (${primaryMessage}): ${cleanupError}`
          );
        } else {
          throw new Error(cleanupError);
        }
      }
    }
  });
});
