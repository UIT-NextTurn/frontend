import { TenantAdminApiError } from '@/features/tenant-admin/tenant-admin-api';

import {
  BADGE_CLASSNAME,
  NUQS_OPTIONS,
  SELECT_CLASSNAME,
  buildUrlStatePatch,
  clampPercentage,
  normalizeOptionalText,
  readQueryErrorMessage,
} from './tenant-admin-helpers';

type PatchState = {
  a: string | null;
  b: string | null;
  c: string | null;
};

describe('tenant-admin shared helpers', () => {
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
});
