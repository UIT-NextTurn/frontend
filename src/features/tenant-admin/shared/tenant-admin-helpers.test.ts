import { TenantAdminApiError } from '@/features/tenant-admin/tenant-admin-api';

import {
  BADGE_CLASSNAME,
  NUQS_OPTIONS,
  SELECT_CLASSNAME,
  buildUrlStatePatch,
  clampPercentage,
  fetchAllPaginatedOptions,
  formatFilterOptionLabel,
  normalizeOptionalText,
  readQueryErrorMessage,
} from './tenant-admin-helpers';

type PatchState = {
  a: string | null;
  b: string | null;
  c: string | null;
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('tenant-admin shared helpers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('clamps percentages and defaults non-finite values to zero', () => {
    expect(clampPercentage(-5)).toBe(0);
    expect(clampPercentage(50)).toBe(50);
    expect(clampPercentage(150)).toBe(100);
    expect(clampPercentage(Number.NaN)).toBe(0);
    expect(clampPercentage(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('reads query error messages from API errors, generic errors, and empty states', () => {
    expect(readQueryErrorMessage(new TenantAdminApiError('Lỗi rõ ràng', 500), 'dự phòng')).toBe(
      'Lỗi rõ ràng'
    );
    expect(readQueryErrorMessage(new Error('network'), 'dự phòng')).toBe('dự phòng');
    expect(readQueryErrorMessage(null, 'dự phòng')).toBeNull();
    expect(readQueryErrorMessage(undefined, 'dự phòng')).toBeNull();
  });

  it('trims blank optional text to null', () => {
    expect(normalizeOptionalText('  value  ')).toBe('value');
    expect(normalizeOptionalText('   ')).toBeNull();
    expect(normalizeOptionalText(null)).toBeNull();
    expect(normalizeOptionalText(undefined)).toBeNull();
  });

  it('builds a URL patch containing only changed keys', () => {
    const keys: ReadonlyArray<keyof PatchState> = ['a', 'b', 'c'];
    const raw: PatchState = { a: null, b: 'x', c: null };
    const desired: PatchState = { a: 'y', b: 'x', c: null };

    expect(buildUrlStatePatch(keys, raw, desired)).toEqual({ a: 'y' });
    expect(buildUrlStatePatch(keys, raw, { ...raw })).toEqual({});
    expect(typeof SELECT_CLASSNAME).toBe('string');
    expect(typeof BADGE_CLASSNAME).toBe('string');
    expect(NUQS_OPTIONS).toEqual({
      history: 'replace',
      shallow: true,
      clearOnDefault: true,
    });
  });

  it('fetches every page of paginated filter options and merges them in order', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost:3000');
      const page = Number(url.searchParams.get('page'));
      expect(url.searchParams.get('size')).toBe('100');
      expect(url.searchParams.get('role')).toBe('SERVICE_POINT');
      if (page === 1) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: 'a' }], page: 1, size: 100, totalElements: 3, totalPages: 3 },
        });
      }
      if (page === 2) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: 'b' }], page: 2, size: 100, totalElements: 3, totalPages: 3 },
        });
      }
      return jsonResponse({
        success: true,
        data: { items: [{ id: 'c' }], page: 3, size: 100, totalElements: 3, totalPages: 3 },
      });
    });

    const items = await fetchAllPaginatedOptions<{ id: string }>('/api/tenant/staff', {
      role: 'SERVICE_POINT',
    });

    expect(items.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(fetchSpy).toHaveBeenCalledWith('/api/tenant/staff?page=1&size=100&role=SERVICE_POINT', {
      cache: 'no-store',
    });
    expect(fetchSpy).toHaveBeenCalledWith('/api/tenant/staff?page=2&size=100&role=SERVICE_POINT', {
      cache: 'no-store',
    });
    expect(fetchSpy).toHaveBeenCalledWith('/api/tenant/staff?page=3&size=100&role=SERVICE_POINT', {
      cache: 'no-store',
    });
  });

  it('stops after the first page when totalPages is one or malformed', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { items: [{ id: 'a' }], page: 1, size: 100, totalElements: 1, totalPages: 1 },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            items: [{ id: 'b' }],
            page: 1,
            size: 100,
            totalElements: 1,
            totalPages: Number.NaN,
          },
        })
      );

    const singlePage = await fetchAllPaginatedOptions<{ id: string }>('/api/tenant/services');
    const malformed = await fetchAllPaginatedOptions<{ id: string }>('/api/tenant/services');

    expect(singlePage.map((item) => item.id)).toEqual(['a']);
    expect(malformed.map((item) => item.id)).toEqual(['b']);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('labels inactive filter options while keeping active labels unchanged', () => {
    expect(formatFilterOptionLabel('SVC-001 — Khám tổng quát', 'ACTIVE')).toBe(
      'SVC-001 — Khám tổng quát'
    );
    expect(formatFilterOptionLabel('SVC-002 — Khám cũ', 'INACTIVE')).toBe(
      'SVC-002 — Khám cũ (Ngừng hoạt động)'
    );
  });
});
