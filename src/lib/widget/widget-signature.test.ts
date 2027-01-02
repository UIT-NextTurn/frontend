import { createHmac } from 'node:crypto';

import {
  buildWidgetBusinessCanonicalString,
  verifyWidgetHmacSignature,
  verifyWidgetSsoRequestPayload,
} from './widget-signature';

describe('widget-signature', () => {
  const widgetApiKey = 'nt_pub_clinic_saigon';
  const widgetSecretKey = 'nt_sec_test_secret_key_for_hmac_verification';
  const allowedOrigins = ['https://portal.business.vn', 'https://app.business.vn:8443'];
  const nowSec = 1_796_470_000;

  function buildSignedPayload(overrides: Record<string, unknown> = {}) {
    const base = {
      widgetApiKey,
      externalMemberId: 'MEM-998877',
      email: 'khach.nguyen@example.com',
      phoneNumber: '0901234567',
      fullName: 'Nguyen Van Khach',
      timestamp: nowSec,
      originDomain: 'https://portal.business.vn',
      nonce: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      ...overrides,
    };

    const canonical = buildWidgetBusinessCanonicalString({
      widgetApiKey: String(base.widgetApiKey),
      externalMemberId: String(base.externalMemberId),
      email: String(base.email ?? '').toLowerCase(),
      phoneNumber: String(base.phoneNumber ?? ''),
      fullName: String(base.fullName),
      timestamp: Number(base.timestamp),
      originDomain: String(base.originDomain),
      nonce: String(base.nonce),
    });

    const signature = createHmac('sha256', Buffer.from(widgetSecretKey, 'utf8'))
      .update(canonical, 'utf8')
      .digest('hex');

    return { ...base, signature };
  }

  it('validates 8-field payload without widgetSecretKey and preserves original hex or Base64 signature', () => {
    const canonical = buildWidgetBusinessCanonicalString({
      widgetApiKey,
      externalMemberId: 'MEM-998877',
      email: 'khach.nguyen@example.com',
      phoneNumber: '0901234567',
      fullName: 'Nguyen Van Khach',
      timestamp: nowSec,
      originDomain: 'https://portal.business.vn',
      nonce: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    });
    const hexSig = createHmac('sha256', widgetSecretKey)
      .update(canonical, 'utf8')
      .digest('hex')
      .toUpperCase();
    const base64Sig = createHmac('sha256', widgetSecretKey)
      .update(canonical, 'utf8')
      .digest('base64');

    const basePayload = buildSignedPayload({ email: '  Khach.Nguyen@Example.COM  ' });

    const hexResult = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://Portal.Business.VN/',
      payload: { ...basePayload, signature: hexSig },
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });

    expect(hexResult).toEqual({
      ok: true,
      normalized: {
        widgetApiKey,
        externalMemberId: 'MEM-998877',
        email: 'khach.nguyen@example.com',
        phoneNumber: '0901234567',
        fullName: 'Nguyen Van Khach',
        timestamp: nowSec,
        originDomain: 'https://portal.business.vn',
        nonce: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      },
      signature: hexSig,
    });

    const b64Result = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: { ...basePayload, signature: base64Sig },
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(b64Result).toEqual({
      ok: true,
      normalized: {
        widgetApiKey,
        externalMemberId: 'MEM-998877',
        email: 'khach.nguyen@example.com',
        phoneNumber: '0901234567',
        fullName: 'Nguyen Van Khach',
        timestamp: nowSec,
        originDomain: 'https://portal.business.vn',
        nonce: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      },
      signature: base64Sig,
    });
  });

  it('rejects delimiter characters (|, \\r, \\n) in any field with 400 WIDGET_VALIDATION_FAILED', () => {
    for (const field of [
      'externalMemberId',
      'email',
      'phoneNumber',
      'fullName',
      'originDomain',
      'nonce',
    ]) {
      for (const badChar of ['|', '\r', '\n']) {
        const payload = buildSignedPayload({ [field]: `bad${badChar}val` });
        const result = verifyWidgetSsoRequestPayload({
          hostOrigin: 'https://portal.business.vn',
          payload,
          expectedWidgetApiKey: widgetApiKey,
          allowedOrigins,
          nowSec,
        });

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.status).toBe(400);
          expect(result.errorCode).toBe('WIDGET_VALIDATION_FAILED');
        }
      }
    }
  });

  it('rejects missing contact pair, invalid nonce, and millisecond timestamps with 400 WIDGET_VALIDATION_FAILED', () => {
    const noContact = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ email: '', phoneNumber: '' }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(noContact).toMatchObject({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
    });

    const shortNonce = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ nonce: 'too-short' }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(shortNonce).toMatchObject({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
    });

    const msTimestamp = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ timestamp: nowSec * 1000 }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(msTimestamp).toMatchObject({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
    });
  });

  it('enforces +-300s timestamp skew window and returns 401 WIDGET_SIGNATURE_EXPIRED', () => {
    const atBoundary = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ timestamp: nowSec - 300 }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(atBoundary.ok).toBe(true);

    const pastExpired = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ timestamp: nowSec - 301 }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(pastExpired).toMatchObject({
      ok: false,
      status: 401,
      errorCode: 'WIDGET_SIGNATURE_EXPIRED',
    });

    const futureExpired = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ timestamp: nowSec + 301 }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(futureExpired).toMatchObject({
      ok: false,
      status: 401,
      errorCode: 'WIDGET_SIGNATURE_EXPIRED',
    });
  });

  it('rejects hostOrigin mismatch or untrusted origin with 403 WIDGET_ORIGIN_UNTRUSTED', () => {
    const mismatch = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://app.business.vn:8443',
      payload: buildSignedPayload({ originDomain: 'https://portal.business.vn' }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(mismatch).toMatchObject({
      ok: false,
      status: 403,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });

    const untrusted = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://evil.example',
      payload: buildSignedPayload({ originDomain: 'https://evil.example' }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(untrusted).toMatchObject({
      ok: false,
      status: 403,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });
  });

  it('permits explicitly registered http://localhost[:port] origins in NODE_ENV=production', () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      const localOrigins = ['http://localhost:4000', 'https://portal.business.vn'];
      const okResult = verifyWidgetSsoRequestPayload({
        hostOrigin: 'http://LOCALHOST:4000/',
        payload: buildSignedPayload({ originDomain: 'http://localhost:4000' }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins: localOrigins,
        nowSec,
      });
      expect(okResult.ok).toBe(true);
      if (okResult.ok) {
        expect(okResult.normalized.originDomain).toBe('http://localhost:4000');
      }

      const wrongPort = verifyWidgetSsoRequestPayload({
        hostOrigin: 'http://localhost:9999',
        payload: buildSignedPayload({ originDomain: 'http://localhost:9999' }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins: localOrigins,
        nowSec,
      });
      expect(wrongPort).toMatchObject({
        ok: false,
        status: 403,
        errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
      });

      const nonLocalHttp = verifyWidgetSsoRequestPayload({
        hostOrigin: 'http://evil.example',
        payload: buildSignedPayload({ originDomain: 'http://evil.example' }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins: ['http://evil.example'],
        nowSec,
      });
      expect(nonLocalHttp).toMatchObject({
        ok: false,
        status: 403,
        errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
      });
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });

  it('rejects malformed signature formats and wrong widgetApiKey cleanly', () => {
    const badFormat = buildSignedPayload();
    badFormat.signature = 'not-a-valid-hmac';
    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: badFormat,
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toMatchObject({
      ok: false,
      status: 401,
      errorCode: 'WIDGET_SIGNATURE_INVALID',
    });

    const wrongKey = verifyWidgetSsoRequestPayload({
      hostOrigin: 'https://portal.business.vn',
      payload: buildSignedPayload({ widgetApiKey: 'nt_pub_wrong' }),
      expectedWidgetApiKey: widgetApiKey,
      allowedOrigins,
      nowSec,
    });
    expect(wrongKey).toMatchObject({
      ok: false,
      status: 401,
      errorCode: 'WIDGET_KEY_INVALID',
    });

    expect(verifyWidgetHmacSignature('abc', widgetSecretKey, 'not-hex-or-base64')).toBe(false);
  });

  it('returns exact Vietnamese validation messages for malformed hostOrigin, payload shape, email, and timestamp', () => {
    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: '   ',
        payload: buildSignedPayload(),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Dữ liệu nguồn tích hợp không hợp lệ.',
    });

    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: ['not-an-object'],
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Dữ liệu xác thực không hợp lệ.',
    });

    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: buildSignedPayload({ email: 'not-an-email' }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Email không đúng định dạng.',
    });

    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: buildSignedPayload({ timestamp: nowSec + 0.5 }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Mốc thời gian xác thực không hợp lệ.',
    });

    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: buildSignedPayload({ externalMemberId: 'M'.repeat(129) }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Mã thành viên không hợp lệ.',
    });

    expect(
      verifyWidgetSsoRequestPayload({
        hostOrigin: 'https://portal.business.vn',
        payload: buildSignedPayload({ fullName: 'A'.repeat(151) }),
        expectedWidgetApiKey: widgetApiKey,
        allowedOrigins,
        nowSec,
      })
    ).toEqual({
      ok: false,
      status: 400,
      errorCode: 'WIDGET_VALIDATION_FAILED',
      message: 'Họ và tên khách hàng không hợp lệ.',
    });
  });
});
