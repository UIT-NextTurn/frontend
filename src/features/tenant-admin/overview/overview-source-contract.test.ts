import { readProjectSource } from '@/lib/testing/read-project-source';

const OVERVIEW_CLIENT_SOURCES = [
  'src/features/tenant-admin/overview/overview-screen.tsx',
  'src/features/tenant-admin/overview/use-live-overview.ts',
];

describe('Live operations overview transport contract', () => {
  it.each(OVERVIEW_CLIENT_SOURCES)(
    '%s never starts background polling or opens its own EventSource',
    (file) => {
      const source = readProjectSource(file);

      expect(source).not.toMatch(/\bsetInterval\s*\(/);
      expect(source).not.toMatch(/new\s+EventSource\s*\(/);
    }
  );

  it('uses only the same-origin Tenant Administrator BFF endpoints for REST hydration and manual refresh', () => {
    const source = readProjectSource('src/features/tenant-admin/overview/use-live-overview.ts');

    expect(source).toMatch(/\/api\/tenant\/dashboard\/overview/);
    expect(source).toMatch(/\/api\/tenant\/analytics\/service-performance\?preset=TODAY/);
    expect(source).not.toMatch(/\/api\/v1\//);
    expect(source).not.toMatch(/\bsetTimeout\s*\(/);
  });
});
