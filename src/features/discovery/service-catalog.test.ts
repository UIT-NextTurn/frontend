import type { PublicService } from './discovery.schemas';
import { filterActiveServices } from './service-catalog';

function service(overrides: Partial<PublicService>): PublicService {
  return {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Tư vấn trực tiếp',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    ...overrides,
  };
}

describe('filterActiveServices', () => {
  it('keeps ACTIVE services only', () => {
    const active = service({ id: 'svc-active' });
    const inactive = service({ id: 'svc-inactive', status: 'INACTIVE' });

    expect(filterActiveServices([active, inactive])).toEqual([active]);
  });

  it('returns every ACTIVE service when the backend returns none inactive', () => {
    const services = [service({ id: 'svc-1' }), service({ id: 'svc-2' })];

    expect(filterActiveServices(services)).toEqual(services);
  });

  it('returns an empty list when the catalog has no ACTIVE service', () => {
    expect(filterActiveServices([service({ id: 'svc-inactive', status: 'INACTIVE' })])).toEqual([]);
  });

  it('does not return the source array reference', () => {
    const services = [service({})];
    const filtered = filterActiveServices(services);

    expect(filtered).not.toBe(services);
  });
});
