/** @jest-environment node */

import nextConfig from '../../next.config';
import { createDevApiRewrites } from './dev-api-rewrites';

describe('createDevApiRewrites', () => {
  it('returns no rewrites outside development', () => {
    const rewrites = createDevApiRewrites({
      NODE_ENV: 'production',
      NEXTTURN_BACKEND_URL: 'http://127.0.0.1:8080',
    });

    expect(rewrites).toEqual([]);
  });

  it('proxies /api/v1 to NEXTTURN_BACKEND_URL during development', () => {
    const rewrites = createDevApiRewrites({
      NODE_ENV: 'development',
      NEXTTURN_BACKEND_URL: 'http://127.0.0.1:8080',
    });

    expect(rewrites).toEqual([
      {
        source: '/api/v1/:path*',
        destination: 'http://127.0.0.1:8080/api/v1/:path*',
      },
    ]);
  });

  it('normalizes trailing slashes on the backend URL', () => {
    const rewrites = createDevApiRewrites({
      NODE_ENV: 'development',
      NEXTTURN_BACKEND_URL: 'https://nextturn-dev.li-pomano.ts.net:8080///',
    });

    expect(rewrites[0]?.destination).toBe(
      'https://nextturn-dev.li-pomano.ts.net:8080/api/v1/:path*'
    );
  });

  it.each([
    { label: 'missing', backendUrl: undefined },
    { label: 'blank', backendUrl: '   ' },
    { label: 'not a URL', backendUrl: 'backend.internal:8080' },
    { label: 'unsupported protocol', backendUrl: 'ftp://backend.internal:8080' },
  ])('disables the rewrite when the backend URL is $label', ({ backendUrl }) => {
    const rewrites = createDevApiRewrites({
      NODE_ENV: 'development',
      NEXTTURN_BACKEND_URL: backendUrl,
    });

    expect(rewrites).toEqual([]);
  });
});

describe('next config SSE topology', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  function setNodeEnv(value: string): void {
    Object.assign(process.env, { NODE_ENV: value });
  }

  afterEach(() => {
    setNodeEnv(originalNodeEnv);
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
  });

  it('disables Next.js response compression so SSE frames are not buffered', () => {
    expect(nextConfig.compress).toBe(false);
  });

  it('registers the /api/v1 rewrite when running next dev', async () => {
    setNodeEnv('development');
    process.env.NEXTTURN_BACKEND_URL = 'http://127.0.0.1:8080/';

    if (typeof nextConfig.rewrites !== 'function') {
      throw new Error('next.config.ts must expose a rewrites() function.');
    }

    const rewrites = await nextConfig.rewrites();
    expect(Array.isArray(rewrites)).toBe(true);
    if (!Array.isArray(rewrites)) {
      throw new Error('next.config.ts rewrites() must return an array.');
    }

    expect(rewrites).toContainEqual({
      source: '/api/v1/:path*',
      destination: 'http://127.0.0.1:8080/api/v1/:path*',
    });
  });

  it('does not register rewrites for next start (production)', async () => {
    setNodeEnv('production');
    process.env.NEXTTURN_BACKEND_URL = 'http://127.0.0.1:8080';

    if (typeof nextConfig.rewrites !== 'function') {
      throw new Error('next.config.ts must expose a rewrites() function.');
    }

    expect(await nextConfig.rewrites()).toEqual([]);
  });
});
