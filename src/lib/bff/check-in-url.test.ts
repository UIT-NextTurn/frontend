/** @jest-environment node */

import { rewriteReceptionCheckInUrl, rewriteReceptionQrResponseUrl } from './check-in-url';

describe('check-in-url rewriter', () => {
  it('rewrites a relative backend checkInUrl to an absolute tenant-scoped URL', () => {
    const rewritten = rewriteReceptionCheckInUrl(
      '/check-in?tenantCode=clinic-sai-gon&token=dyn-token-60s',
      {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'clinic-sai-gon',
      }
    );

    expect(rewritten).toBe('https://app.nextturn.vn/clinic-sai-gon/check-in?token=dyn-token-60s');
  });

  it('preserves optional serviceId and drops tenantCode from query parameters', () => {
    const rewritten = rewriteReceptionCheckInUrl(
      '/check-in?tenantCode=clinic-sai-gon&token=static-tok&serviceId=svc-uuid-1',
      {
        origin: 'http://localhost:3000/some/ignored/path',
        tenantSlug: 'clinic-sai-gon',
      }
    );

    expect(rewritten).toBe(
      'http://localhost:3000/clinic-sai-gon/check-in?token=static-tok&serviceId=svc-uuid-1'
    );
  });

  it('falls back to fallbackToken when checkInUrl omits the token parameter', () => {
    const rewritten = rewriteReceptionCheckInUrl('/check-in?tenantCode=clinic-sai-gon', {
      origin: 'https://app.nextturn.vn',
      tenantSlug: 'clinic-sai-gon',
      fallbackToken: '  qr-fallback-token  ',
    });

    expect(rewritten).toBe(
      'https://app.nextturn.vn/clinic-sai-gon/check-in?token=qr-fallback-token'
    );
  });

  it('rejects unsafe origins, invalid tenant slugs, or missing token parameter', () => {
    expect(
      rewriteReceptionCheckInUrl('/check-in?token=abc', {
        origin: 'javascript:alert(1)',
        tenantSlug: 'clinic-sai-gon',
      })
    ).toBeNull();

    expect(
      rewriteReceptionCheckInUrl('/check-in?token=abc', {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'INVALID_SLUG',
      })
    ).toBeNull();

    expect(
      rewriteReceptionCheckInUrl('/check-in?tenantCode=clinic-sai-gon', {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'clinic-sai-gon',
      })
    ).toBeNull();

    expect(
      rewriteReceptionCheckInUrl('   ', {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'clinic-sai-gon',
      })
    ).toBeNull();
  });

  it('rewrites checkInUrl on both STATIC and DYNAMIC ReceptionQrResponse payloads', () => {
    const dynamicRes = rewriteReceptionQrResponseUrl(
      {
        receptionPointId: 'rp-1',
        qrMode: 'DYNAMIC',
        qrToken: 'dyn-1',
        checkInUrl: '/check-in?tenantCode=clinic-sai-gon&token=dyn-1',
        remainingSeconds: 42,
      },
      {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'clinic-sai-gon',
      }
    );

    expect(dynamicRes?.checkInUrl).toBe(
      'https://app.nextturn.vn/clinic-sai-gon/check-in?token=dyn-1'
    );
    expect(dynamicRes?.remainingSeconds).toBe(42);

    const staticRes = rewriteReceptionQrResponseUrl(
      {
        receptionPointId: 'rp-2',
        qrMode: 'STATIC',
        qrToken: 'sta-1',
        checkInUrl: '/check-in?tenantCode=clinic-sai-gon&token=sta-1&serviceId=svc-9',
      },
      {
        origin: 'https://app.nextturn.vn',
        tenantSlug: 'clinic-sai-gon',
      }
    );

    expect(staticRes?.checkInUrl).toBe(
      'https://app.nextturn.vn/clinic-sai-gon/check-in?token=sta-1&serviceId=svc-9'
    );

    expect(
      rewriteReceptionQrResponseUrl(
        { receptionPointId: 'rp-3', checkInUrl: null },
        { origin: 'https://app.nextturn.vn', tenantSlug: 'clinic-sai-gon' }
      )
    ).toBeNull();
  });

  it('returns null when the QR response checkInUrl cannot be rewritten', () => {
    expect(
      rewriteReceptionQrResponseUrl(
        {
          receptionPointId: 'rp-4',
          checkInUrl: '/check-in?tenantCode=clinic-sai-gon',
        },
        { origin: 'https://app.nextturn.vn', tenantSlug: 'clinic-sai-gon' }
      )
    ).toBeNull();
  });
});
