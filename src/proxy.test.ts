/** @jest-environment node */

import { NextRequest } from 'next/server';

import { proxy } from './proxy';

describe('src/proxy.ts', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      WIDGET_TENANTS_CONFIG: JSON.stringify({
        'pk-alpha': {
          widgetApiKey: 'nt_pub_alpha',
          widgetSecretKey: 'nt_sec_alpha_secret_123456',
          allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
        },
      }),
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('sets Content-Security-Policy frame-ancestors on /<tenantSlug>/widget for configured Tenants', () => {
    const request = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'https://portal.business.vn/booking',
      },
    });

    const response = proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
  });

  it('sets restrictive frame-ancestors self when Tenant is unconfigured and allows direct loads without Referer', () => {
    const request = new NextRequest('https://nextturn.example/pk-unconfigured/widget');

    const response = proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
  });

  it('rejects untrusted host origins on /<tenantSlug>/widget with 403 WIDGET_ORIGIN_UNTRUSTED', async () => {
    const untrustedRefererReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'https://evil.example/frame.html',
      },
    });

    const res1 = proxy(untrustedRefererReq);
    expect(res1.status).toBe(403);
    expect(res1.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
    const body1 = await res1.json();
    expect(body1).toMatchObject({
      success: false,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });

    const untrustedOriginReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        origin: 'https://evil.example',
      },
    });

    const res2 = proxy(untrustedOriginReq);
    expect(res2.status).toBe(403);
    const body2 = await res2.json();
    expect(body2.errorCode).toBe('WIDGET_ORIGIN_UNTRUSTED');

    const malformedRefererReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'not-a-valid-url',
      },
    });
    expect(proxy(malformedRefererReq).status).toBe(403);
  });

  it('honors x-forwarded-host/proto for same-origin loads and passes non-widget routes through', () => {
    const forwardedReq = new NextRequest('http://127.0.0.1:3000/pk-alpha/widget', {
      headers: {
        'x-forwarded-host': 'nextturn.example',
        'x-forwarded-proto': 'https',
        origin: 'https://nextturn.example',
        referer: 'https://nextturn.example/pk-alpha',
      },
    });

    const res = proxy(forwardedReq);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const nonWidgetReq = new NextRequest('https://nextturn.example/pk-alpha/book');
    const nonWidgetRes = proxy(nonWidgetReq);
    expect(nonWidgetRes.status).toBe(200);
    expect(nonWidgetRes.headers.get('Content-Security-Policy')).toBeNull();
  });

  it('emits frame-ancestors CSP on /<tenantSlug>/appointments/[appointmentCode] and allows normal top-level web loads while blocking untrusted iframe embedding', () => {
    const inIframeReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001?presentation=widget',
      {
        headers: {
          referer: 'https://portal.business.vn/booking',
          'sec-fetch-dest': 'iframe',
        },
      }
    );
    const inIframeRes = proxy(inIframeReq);
    expect(inIframeRes.status).toBe(200);
    expect(inIframeRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const evilIframeReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001?presentation=widget',
      {
        headers: {
          referer: 'https://evil.example/frame.html',
          'sec-fetch-dest': 'iframe',
        },
      }
    );
    const evilIframeRes = proxy(evilIframeReq);
    expect(evilIframeRes.status).toBe(403);
    expect(evilIframeRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const webEmailLinkReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001',
      {
        headers: {
          referer: 'https://mail.google.com/',
          'sec-fetch-dest': 'document',
        },
      }
    );
    const webEmailLinkRes = proxy(webEmailLinkReq);
    expect(webEmailLinkRes.status).toBe(200);
    expect(webEmailLinkRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
  });
});
