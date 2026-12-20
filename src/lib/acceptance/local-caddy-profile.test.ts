/** @jest-environment node */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const profile = readFileSync(join(process.cwd(), 'caddy', 'local.Caddyfile'), 'utf8');

const SSE_STREAM_PATHS = [
  '/api/v1/public/queue/display/stream',
  '/api/v1/public/tickets/*/stream',
  '/api/v1/dashboard/overview/stream',
  '/api/v1/central/dashboard/overview/stream',
] as const;

function findDirectiveLine(prefix: RegExp): string {
  const line = profile.split(/\r?\n/).find((candidate) => prefix.test(candidate.trim()));
  if (!line) {
    throw new Error(`Caddy profile is missing a directive matching ${String(prefix)}.`);
  }

  return line;
}

describe('local Caddy acceptance profile', () => {
  it('serves the local origin without automatic HTTPS', () => {
    expect(profile).toMatch(/auto_https\s+off/);
  });

  it('routes /api/* to the backend upstream', () => {
    expect(profile).toMatch(/handle\s+@backend\s*\{/);
    expect(profile).toMatch(/reverse_proxy\s+\{\$NEXTTURN_BACKEND_UPSTREAM:[^}]+\}/);
  });

  it('routes Next.js BFF paths to the frontend before the backend catch-all', () => {
    const bffMatcher = profile.split(/\r?\n/).find((line) => /^\s*@bff\s+path\s+/.test(line));
    expect(bffMatcher).toBeDefined();
    expect(bffMatcher).toContain('/api/auth/*');
    expect(bffMatcher).toContain('/api/counter/*');
    expect(bffMatcher).toContain('/api/dashboard/*');
    expect(bffMatcher).toContain('/api/public/*');
    expect(bffMatcher).toContain('/api/tenant/*');
    expect(bffMatcher).toContain('/api/widget/*');
    expect(profile.indexOf('handle @bff')).toBeLessThan(profile.indexOf('handle @backend'));
    expect(profile).toMatch(
      /handle\s+@bff\s*\{[\s\S]*?reverse_proxy\s+\{\$NEXTTURN_FRONTEND_UPSTREAM:[^}]+\}/
    );
  });

  it('flushes backend responses immediately with flush_interval -1', () => {
    expect(profile).toMatch(
      /handle\s+@backend\s*\{[\s\S]*?reverse_proxy\s+\{\$NEXTTURN_BACKEND_UPSTREAM:[^}]+\}\s*\{[\s\S]*?flush_interval\s+-1/
    );
  });

  it('serves non-API traffic from the frontend upstream', () => {
    expect(profile).toMatch(/reverse_proxy\s+\{\$NEXTTURN_FRONTEND_UPSTREAM:[^}]+\}/);
  });

  it.each(SSE_STREAM_PATHS)('excludes %s from response compression', (path) => {
    const compressionMatcher = findDirectiveLine(/^@compressible\s+not\s+path\s+/);

    expect(compressionMatcher).toContain(path);
    expect(profile).toMatch(/encode\s+@compressible\s+zstd\s+gzip/);
  });
});
