/** @jest-environment node */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BACKEND_SSE_ROUTES, checkLocalCaddyProfile } from '../../acceptance/support/caddy-profile';

const PROFILE = readFileSync(join(process.cwd(), 'caddy', 'local.Caddyfile'), 'utf8');

const MINIMAL_VALID_PROFILE = `http://{$NEXTTURN_CADDY_ADDR:127.0.0.1:8090} {
  @compressible not path /api/v1/public/queue/display/stream /api/v1/public/tickets/*/stream /api/v1/dashboard/overview/stream /api/v1/central/dashboard/overview/stream
  encode @compressible zstd gzip
  handle @backend {
    reverse_proxy {$NEXTTURN_BACKEND_UPSTREAM:127.0.0.1:8080} {
      flush_interval -1
    }
  }
}`;

describe('checkLocalCaddyProfile', () => {
  it('accepts the local Caddy acceptance profile with all SSE invariants', () => {
    const result = checkLocalCaddyProfile(PROFILE);

    expect(result.issues).toEqual([]);
    expect(result.isValid).toBe(true);
    expect(result.compressionMatcher).toBe('compressible');
    expect(result.hasCompressionDirective).toBe(true);
    expect(result.hasBackendUpstreamRoute).toBe(true);
    expect(result.hasBackendFlushInterval).toBe(true);
    expect(result.missingExcludedRoutes).toEqual([]);
    expect(result.excludedRoutes).toEqual(expect.arrayContaining([...BACKEND_SSE_ROUTES]));
  });

  it('accepts a minimal profile with the four routes, encode directive, and flush_interval -1', () => {
    const result = checkLocalCaddyProfile(MINIMAL_VALID_PROFILE);
    expect(result.isValid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('reports every SSE route missing from the compression exclusion', () => {
    const result = checkLocalCaddyProfile(
      PROFILE.replace(
        '@compressible not path /api/v1/public/queue/display/stream /api/v1/public/tickets/*/stream',
        '@compressible not path /api/v1/public/queue/display/stream'
      )
    );

    expect(result.isValid).toBe(false);
    expect(result.missingExcludedRoutes).toEqual(['/api/v1/public/tickets/*/stream']);
    expect(result.issues.join(' ')).toContain('/api/v1/public/tickets/*/stream');
  });

  it('rejects an encode directive that does not include both zstd and gzip', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace('encode @compressible zstd gzip', 'encode @compressible gzip')
    );

    expect(result.isValid).toBe(false);
    expect(result.hasCompressionDirective).toBe(false);
    expect(result.compressionMatcher).toBeNull();
    expect(result.issues.join(' ')).toContain('encode @<matcher> zstd gzip');
    expect(result.issues.join(' ')).toContain('no compression exclusion matcher');
  });

  it('rejects a compression matcher that does not use not path', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace('@compressible not path', '@compressible path')
    );

    expect(result.isValid).toBe(false);
    expect(result.excludedRoutes).toEqual([]);
    expect(result.issues.join(' ')).toContain('must use `not path`');
    expect(result.missingExcludedRoutes).toEqual([...BACKEND_SSE_ROUTES]);
  });

  it('rejects a missing backend handle block', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace('handle @backend', 'handle @other')
    );

    expect(result.isValid).toBe(false);
    expect(result.hasBackendUpstreamRoute).toBe(false);
    expect(result.hasBackendFlushInterval).toBe(false);
    expect(result.issues.join(' ')).toContain('missing the `handle @backend { ... }` block');
  });

  it('rejects a backend handle that does not proxy to the backend upstream', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace('{$NEXTTURN_BACKEND_UPSTREAM:127.0.0.1:8080}', '127.0.0.1:8080')
    );

    expect(result.isValid).toBe(false);
    expect(result.hasBackendUpstreamRoute).toBe(false);
    expect(result.issues.join(' ')).toContain('must proxy to {$NEXTTURN_BACKEND_UPSTREAM:...}');
  });

  it('rejects a backend reverse_proxy without flush_interval -1', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace('flush_interval -1', 'flush_interval 10s')
    );

    expect(result.isValid).toBe(false);
    expect(result.hasBackendUpstreamRoute).toBe(true);
    expect(result.hasBackendFlushInterval).toBe(false);
    expect(result.issues.join(' ')).toContain('flush_interval -1');
  });

  it('rejects a backend reverse_proxy with no options block at all', () => {
    const result = checkLocalCaddyProfile(
      MINIMAL_VALID_PROFILE.replace(/\s*\{\s*flush_interval -1\s*\}/, '')
    );

    expect(result.isValid).toBe(false);
    expect(result.hasBackendUpstreamRoute).toBe(true);
    expect(result.hasBackendFlushInterval).toBe(false);
  });

  it('ignores commented directives when checking the profile', () => {
    const result = checkLocalCaddyProfile(
      `# encode @compressible zstd gzip\n${MINIMAL_VALID_PROFILE}`
    );
    expect(result.isValid).toBe(true);
  });
});
