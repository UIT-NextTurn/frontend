/** @jest-environment node */

import { buildBffErrorResponse } from '@/lib/bff/envelope';
import type { PublicBackendUpstreamFailure } from '@/lib/bff/public-backend-proxy';
import {
  buildIssuedPublicTicketResponse,
  enforceReceptionPointTokenFromBody,
  mapPublicCheckInErrorResponse,
  PUBLIC_CHECKIN_ERROR_MESSAGES,
} from '@/lib/bff/public-check-in';
import { MISSING_RECEPTION_POINT_MESSAGE } from '@/lib/bff/reception-guard';

function makeUpstreamFailure(
  errorCode: string,
  upstreamStatus: number,
  extra: Partial<PublicBackendUpstreamFailure> = {}
): PublicBackendUpstreamFailure {
  return {
    ok: false,
    kind: 'upstream',
    upstreamStatus,
    payload: { success: false, errorCode, message: `raw ${errorCode}` },
    retryAfterHeader: null,
    ...extra,
  };
}

describe('public-check-in', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['CHECKIN_005', 400, 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_005],
    ['CHECKIN_003', 400, 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_003],
    ['CHECKIN_004', 400, 400, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_004],
    ['CHECKIN_001', 404, 404, PUBLIC_CHECKIN_ERROR_MESSAGES.CHECKIN_001],
  ] as const)(
    'maps %s to canonical Vietnamese copy without exposing raw error codes',
    async (code, upstreamStatus, expectedStatus, expectedMessage) => {
      const response = mapPublicCheckInErrorResponse(makeUpstreamFailure(code, upstreamStatus));
      expect(response.status).toBe(expectedStatus);
      await expect(response.json()).resolves.toEqual({
        success: false,
        errorCode: code,
        message: expectedMessage,
      });
    }
  );

  it('delegates route-specific domain errors and falls back to buildMappedBackendErrorResponse', async () => {
    const customResponse = mapPublicCheckInErrorResponse(
      makeUpstreamFailure('TICKET_015', 409),
      (mapped) =>
        mapped.errorCode === 'TICKET_015'
          ? buildBffErrorResponse(409, 'TICKET_015', 'Custom duplicate ticket message')
          : null
    );
    expect(customResponse.status).toBe(409);
    await expect(customResponse.json()).resolves.toEqual({
      success: false,
      errorCode: 'TICKET_015',
      message: 'Custom duplicate ticket message',
    });

    const fallbackResponse = mapPublicCheckInErrorResponse(
      makeUpstreamFailure('TICKET_016', 409),
      () => null
    );
    expect(fallbackResponse.status).toBe(409);
    const body = (await fallbackResponse.json()) as { errorCode: string; message: string };
    expect(body.errorCode).toBe('TICKET_016');
    expect(body.message).toContain('xử lý nhiều yêu cầu cùng lúc');
  });

  it('enforces receptionQrToken from unvalidated body objects and non-objects', async () => {
    const missing = enforceReceptionPointTokenFromBody({ appointmentId: 123 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.response.status).toBe(400);
      await expect(missing.response.json()).resolves.toMatchObject({
        errorCode: 'CHECKIN_004',
        message: MISSING_RECEPTION_POINT_MESSAGE,
      });
    }

    const nonObject = enforceReceptionPointTokenFromBody(null);
    expect(nonObject.ok).toBe(false);

    const valid = enforceReceptionPointTokenFromBody({ receptionQrToken: '  rp-tok-1  ' });
    expect(valid).toEqual({ ok: true, receptionQrToken: 'rp-tok-1' });
  });

  it('projects issued Queue Tickets, logs telemetry when Reception Point is missing, and returns no-store', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const response = buildIssuedPublicTicketResponse(
      {
        success: true,
        data: {
          ticketCode: 'A-101',
          status: 'WAITING',
          customerType: 'APPOINTMENT',
          serviceName: 'Khám tổng quát',
          receptionPointId: null,
          receptionPointName: null,
          customerName: 'Nguyễn Văn A',
          customerPhone: '0901234567',
        },
      },
      {
        path: 'POST /api/v1/public/check-in/appointment',
        tenantCode: 'clinic-sai-gon',
      }
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const json = (await response.json()) as { success: boolean; data: Record<string, unknown> };
    expect(json.success).toBe(true);
    expect(json.data.ticketCode).toBe('A-101');
    expect(json.data).not.toHaveProperty('customerName');
    expect(json.data).not.toHaveProperty('customerPhone');
  });

  it('returns 502 when the issued Queue Ticket payload cannot be projected', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const response = buildIssuedPublicTicketResponse(
      { success: true, data: { status: 'INVALID' } },
      {
        path: 'POST /api/v1/public/check-in/walk-in',
        tenantCode: 'clinic-sai-gon',
      }
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });
});
