import {
  buildSortQuery,
  sanitizeSort,
  serializeSortParams,
  SERVICE_SORT_CONFIG,
  STAFF_SORT_CONFIG,
  TENANT_SORT_CONFIG,
} from './sort';

describe('sanitizeSort', () => {
  it('falls back to the staff default when no sort is supplied', () => {
    expect(sanitizeSort({}, STAFF_SORT_CONFIG)).toEqual({ sort: 'staffCode', direction: 'asc' });
  });

  it('accepts whitelisted sort fields and directions', () => {
    expect(sanitizeSort({ sort: 'fullName', dir: 'desc' }, STAFF_SORT_CONFIG)).toEqual({
      sort: 'fullName',
      direction: 'desc',
    });
    expect(sanitizeSort({ sort: 'createdAt', dir: 'DESC' }, STAFF_SORT_CONFIG)).toEqual({
      sort: 'createdAt',
      direction: 'desc',
    });
  });

  it('falls back to the default field for an unwhitelisted sort key', () => {
    expect(sanitizeSort({ sort: 'password', dir: 'desc' }, SERVICE_SORT_CONFIG)).toEqual({
      sort: 'serviceCode',
      direction: 'desc',
    });
  });

  it('falls back to the per-screen default direction for an invalid dir', () => {
    expect(sanitizeSort({ sort: 'price', dir: 'sideways' }, SERVICE_SORT_CONFIG)).toEqual({
      sort: 'price',
      direction: 'asc',
    });
    expect(sanitizeSort({ sort: 'tenantName', dir: 'sideways' }, TENANT_SORT_CONFIG)).toEqual({
      sort: 'tenantName',
      direction: 'desc',
    });
  });

  it('uses the createdAt DESC default for the tenant list', () => {
    expect(sanitizeSort({}, TENANT_SORT_CONFIG)).toEqual({ sort: 'createdAt', direction: 'desc' });
  });

  it('returns null for screens without a sort control', () => {
    expect(sanitizeSort({ sort: 'createdAt', dir: 'desc' }, null)).toBeNull();
  });
});

describe('sort serialization', () => {
  it('serializes Spring sort as sort=field,dir', () => {
    expect(serializeSortParams({ sort: 'fullName', direction: 'desc' }, 'spring')).toEqual({
      sort: 'fullName,desc',
    });
  });

  it('serializes the tenant list as sortBy and sortDirection', () => {
    expect(serializeSortParams({ sort: 'tenantName', direction: 'asc' }, 'centralTenant')).toEqual({
      sortBy: 'tenantName',
      sortDirection: 'ASC',
    });
  });
});

describe('buildSortQuery', () => {
  it('builds Spring sort params for staff and services', () => {
    expect(buildSortQuery('staff', { sort: 'role', dir: 'asc' })).toEqual({ sort: 'role,asc' });
    expect(buildSortQuery('services', {})).toEqual({ sort: 'serviceCode,asc' });
  });

  it('builds central tenant params without forwarding unwhitelisted keys', () => {
    const params = buildSortQuery('tenants', { sort: 'drop table', dir: 'desc' });
    expect(params).toEqual({ sortBy: 'createdAt', sortDirection: 'DESC' });
    expect(Object.values(params).join(',')).not.toContain('drop table');
  });

  it('omits sort params for feedback and notification logs', () => {
    expect(buildSortQuery('feedback', { sort: 'createdAt', dir: 'desc' })).toEqual({});
    expect(buildSortQuery('notificationLogs', { sort: 'sentAt', dir: 'asc' })).toEqual({});
  });
});
