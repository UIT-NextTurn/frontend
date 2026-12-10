import { z } from 'zod';

import {
  clampPage,
  DEFAULT_PAGE_SIZE,
  normalizePageNumber,
  normalizePageSize,
  normalizePaginatedResult,
  resolvePageRequest,
  toBackendPage,
} from './pagination';

const itemSchema = z.object({ id: z.string() });

describe('page request translation', () => {
  it('translates the 1-based UI page to the 0-based backend page', () => {
    expect(resolvePageRequest({ page: '2', size: '50' })).toEqual({
      page: 2,
      size: 50,
      backendPage: 1,
    });
    expect(toBackendPage(1)).toBe(0);
    expect(toBackendPage('4')).toBe(3);
    expect(toBackendPage(0)).toBe(0);
  });

  it('defaults missing or malformed page values to page 1', () => {
    expect(normalizePageNumber(undefined)).toBe(1);
    expect(normalizePageNumber(null)).toBe(1);
    expect(normalizePageNumber('abc')).toBe(1);
    expect(normalizePageNumber(0)).toBe(1);
    expect(normalizePageNumber(-5)).toBe(1);
    expect(normalizePageNumber(2.9)).toBe(2);
  });

  it('constrains page size to the 20/50/100 allowlist, defaults to 20, and caps at 100', () => {
    expect(DEFAULT_PAGE_SIZE).toBe(20);
    expect(normalizePageSize(20)).toBe(20);
    expect(normalizePageSize('50')).toBe(50);
    expect(normalizePageSize(100)).toBe(100);
    expect(normalizePageSize(101)).toBe(100);
    expect(normalizePageSize(1000)).toBe(100);
    expect(normalizePageSize(15)).toBe(20);
    expect(normalizePageSize(0)).toBe(20);
    expect(normalizePageSize(-1)).toBe(20);
    expect(normalizePageSize('abc')).toBe(20);
    expect(resolvePageRequest({ page: 0, size: 1000 })).toEqual({
      page: 1,
      size: 100,
      backendPage: 0,
    });
    expect(resolvePageRequest({ page: 'nope', size: 30 })).toEqual({
      page: 1,
      size: 20,
      backendPage: 0,
    });
    expect(resolvePageRequest({})).toEqual({ page: 1, size: 20, backendPage: 0 });
  });

  it('clamps a page to the [1, totalPages] window after load', () => {
    expect(clampPage(5, 3)).toBe(3);
    expect(clampPage(0, 3)).toBe(1);
    expect(clampPage(2, 3)).toBe(2);
    expect(clampPage(2, 0)).toBe(1);
    expect(clampPage('bad', 3)).toBe(1);
  });
});

describe('normalizePaginatedResult', () => {
  it('normalizes the root pagination envelope and returns a 1-based page', () => {
    const payload = {
      success: true,
      data: [{ id: 'service-1' }],
      pagination: {
        page: 2,
        size: 20,
        totalElements: 45,
        totalPages: 3,
        hasNext: false,
        hasPrevious: true,
      },
    };

    expect(normalizePaginatedResult(payload, itemSchema)).toEqual({
      items: [{ id: 'service-1' }],
      page: 3,
      size: 20,
      totalElements: 45,
      totalPages: 3,
      clamped: false,
    });
  });

  it('normalizes the nested Spring Page shape', () => {
    const payload = {
      success: true,
      data: {
        content: [{ id: 'feedback-1' }, { id: 'feedback-2' }],
        pageable: {
          pageNumber: 1,
          pageSize: 20,
          sort: { sorted: true, unsorted: false, empty: false },
        },
        totalElements: 45,
        totalPages: 3,
        number: 1,
        size: 20,
        first: false,
        last: false,
        numberOfElements: 2,
        empty: false,
      },
    };

    expect(normalizePaginatedResult(payload, itemSchema)).toEqual({
      items: [{ id: 'feedback-1' }, { id: 'feedback-2' }],
      page: 2,
      size: 20,
      totalElements: 45,
      totalPages: 3,
      clamped: false,
    });
  });

  it('clamps a backend page above totalPages, reports the backend size, and flags the clamp', () => {
    const payload = {
      success: true,
      data: [{ id: 'tenant-1' }],
      pagination: {
        page: 9,
        size: 15,
        totalElements: 45,
        totalPages: 3,
      },
    };

    expect(normalizePaginatedResult(payload, itemSchema)).toEqual({
      items: [{ id: 'tenant-1' }],
      page: 3,
      size: 15,
      totalElements: 45,
      totalPages: 3,
      clamped: true,
    });
  });

  it('reports a backend page size outside the request allowlist without normalizing it', () => {
    const payload = {
      success: true,
      data: [{ id: 'staff-1' }],
      pagination: { page: 1, size: 37, totalElements: 74, totalPages: 2 },
    };

    expect(normalizePaginatedResult(payload, itemSchema)).toEqual({
      items: [{ id: 'staff-1' }],
      page: 2,
      size: 37,
      totalElements: 74,
      totalPages: 2,
      clamped: false,
    });
  });

  it('keeps page 1 when the result set is empty', () => {
    const payload = {
      success: true,
      data: { content: [], number: 0, size: 20, totalElements: 0, totalPages: 0 },
    };

    expect(normalizePaginatedResult(payload, itemSchema)).toEqual({
      items: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      clamped: false,
    });
  });

  it('returns null for unpaged, malformed, or schema-invalid payloads', () => {
    expect(normalizePaginatedResult({ success: true, data: [{ id: 'a' }] }, itemSchema)).toBeNull();
    expect(
      normalizePaginatedResult({ success: true, data: [{ id: 'a' }], pagination: null }, itemSchema)
    ).toBeNull();
    expect(
      normalizePaginatedResult(
        {
          success: true,
          data: [{ id: 'a' }],
          pagination: { page: 0, size: 20, totalElements: 1, totalPages: 1 },
        },
        itemSchema
      )
    ).toEqual({
      items: [{ id: 'a' }],
      page: 1,
      size: 20,
      totalElements: 1,
      totalPages: 1,
      clamped: false,
    });
    expect(
      normalizePaginatedResult(
        {
          success: true,
          data: [{ missingId: true }],
          pagination: { page: 0, size: 20, totalElements: 1, totalPages: 1 },
        },
        itemSchema
      )
    ).toBeNull();
    expect(normalizePaginatedResult(null, itemSchema)).toBeNull();
  });
});
