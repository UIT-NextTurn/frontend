import type { PublicService } from './discovery.schemas';
import { filterServicesByKeyword } from './service-filter';

const services: PublicService[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Tư vấn trực tiếp',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
  },
  {
    id: 'svc-2',
    serviceCode: 'SVC-0002',
    serviceName: 'Khám sức khỏe tổng quát',
    standardDuration: 45,
    price: 500000,
    status: 'ACTIVE',
  },
];

describe('filterServicesByKeyword', () => {
  it('returns every service for a blank keyword', () => {
    expect(filterServicesByKeyword(services, '')).toEqual(services);
    expect(filterServicesByKeyword(services, '   ')).toEqual(services);
  });

  it('matches the service name case-insensitively', () => {
    expect(filterServicesByKeyword(services, 'TƯ VẤN')).toEqual([services[0]]);
  });

  it('matches the service code case-insensitively', () => {
    expect(filterServicesByKeyword(services, 'svc-0002')).toEqual([services[1]]);
  });

  it('trims surrounding whitespace before matching', () => {
    expect(filterServicesByKeyword(services, '  khám  ')).toEqual([services[1]]);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterServicesByKeyword(services, 'chụp x-quang')).toEqual([]);
  });

  it('does not return the source array reference', () => {
    expect(filterServicesByKeyword(services, '')).not.toBe(services);
  });
});
