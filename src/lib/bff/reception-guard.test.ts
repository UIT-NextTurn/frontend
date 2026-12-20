/** @jest-environment node */

import {
  MISSING_RECEPTION_POINT_MESSAGE,
  assertIssuedTicketReceptionPoint,
  enforceReceptionPointSelection,
  enforceReceptionPointToken,
  type ReceptionPointMissingTelemetry,
} from './reception-guard';

describe('reception-guard', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('enforceReceptionPointToken', () => {
    it.each([undefined, null, '', '   ', '\t\n', 123, {}])(
      'rejects missing or blank token %p with HTTP 400 and Vietnamese copy',
      async (rawToken) => {
        const result = enforceReceptionPointToken(rawToken);
        expect(result.ok).toBe(false);
        if (result.ok) {
          throw new Error('Expected guard failure');
        }

        expect(result.response.status).toBe(400);
        const body = (await result.response.json()) as {
          success: boolean;
          errorCode: string;
          message: string;
        };
        expect(body.success).toBe(false);
        expect(body.message).toBe(MISSING_RECEPTION_POINT_MESSAGE);
        expect(body.message).not.toMatch(/CHECKIN_|TICKET_|SYS_/);
      }
    );

    it('accepts and trims a non-empty receptionQrToken', () => {
      const result = enforceReceptionPointToken('  qr-token-123  ');
      expect(result).toEqual({
        ok: true,
        receptionQrToken: 'qr-token-123',
      });
    });
  });

  describe('enforceReceptionPointSelection', () => {
    it.each([undefined, null, '', '   ', '\t\n', 123, {}])(
      'rejects missing or blank receptionPointId %p with the Reception Point message',
      async (rawPointId) => {
        const result = enforceReceptionPointSelection(rawPointId);
        expect(result.ok).toBe(false);
        if (result.ok) {
          throw new Error('Expected guard failure');
        }

        expect(result.response.status).toBe(400);
        const body = (await result.response.json()) as { success: boolean; message: string };
        expect(body.success).toBe(false);
        expect(body.message).toBe(MISSING_RECEPTION_POINT_MESSAGE);
      }
    );

    it('accepts and trims a non-empty receptionPointId', () => {
      expect(enforceReceptionPointSelection('  rp-1  ')).toEqual({
        ok: true,
        receptionPointId: 'rp-1',
      });
    });
  });

  describe('assertIssuedTicketReceptionPoint', () => {
    it('returns true and emits no telemetry when both receptionPointId and receptionPointName are present', () => {
      const logger = jest.fn();
      const ok = assertIssuedTicketReceptionPoint(
        {
          ticketCode: 'A-001',
          receptionPointId: 'rp-1',
          receptionPointName: 'Quầy tiếp đón chính',
        },
        {
          path: 'POST /api/v1/public/check-in/walk-in',
          tenantCode: 'clinic-sai-gon',
          logger,
        }
      );

      expect(ok).toBe(true);
      expect(logger).not.toHaveBeenCalled();
    });

    it('emits structured reception_point_missing telemetry when reception fields are missing', () => {
      const captured: ReceptionPointMissingTelemetry[] = [];
      const ok = assertIssuedTicketReceptionPoint(
        {
          ticketCode: 'A-002',
          receptionPointId: null,
          receptionPointName: '   ',
        },
        {
          path: 'POST /api/v1/public/check-in/appointment',
          tenantCode: 'clinic-sai-gon',
          logger: (entry) => captured.push(entry),
        }
      );

      expect(ok).toBe(false);
      expect(captured).toEqual([
        {
          event: 'reception_point_missing',
          path: 'POST /api/v1/public/check-in/appointment',
          tenantCode: 'clinic-sai-gon',
          ticketCode: 'A-002',
          missingFields: ['receptionPointId', 'receptionPointName'],
        },
      ]);
    });

    it('uses console.warn JSON telemetry by default without throwing', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const ok = assertIssuedTicketReceptionPoint(
        {
          ticketCode: 'A-003',
          receptionPointId: 'rp-1',
        },
        {
          path: 'POST /api/v1/public/tickets',
          tenantCode: 'clinic-sai-gon',
        }
      );

      expect(ok).toBe(false);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      const parsed = JSON.parse(
        String(warnSpy.mock.calls[0]?.[0])
      ) as ReceptionPointMissingTelemetry;
      expect(parsed.event).toBe('reception_point_missing');
      expect(parsed.missingFields).toEqual(['receptionPointName']);
    });
  });
});
