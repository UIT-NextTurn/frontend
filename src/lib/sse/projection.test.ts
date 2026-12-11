import { isRecord, readBoolean, readNumber, readString } from './projection';

describe('isRecord', () => {
  it('accepts plain objects', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ status: 'WAITING' })).toBe(true);
  });

  it('rejects null, primitives, and arrays', () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord('snapshot')).toBe(false);
    expect(isRecord(42)).toBe(false);
    expect(isRecord([])).toBe(false);
  });
});

describe('readString', () => {
  it('returns string values and null for every other type', () => {
    expect(readString({ value: 'A-001' }, 'value')).toBe('A-001');
    expect(readString({ value: '' }, 'value')).toBe('');
    expect(readString({ value: 7 }, 'value')).toBeNull();
    expect(readString({ value: null }, 'value')).toBeNull();
    expect(readString({}, 'value')).toBeNull();
  });
});

describe('readNumber', () => {
  it('returns finite numbers and null for every other value', () => {
    expect(readNumber({ value: 0 }, 'value')).toBe(0);
    expect(readNumber({ value: 12.5 }, 'value')).toBe(12.5);
    expect(readNumber({ value: '7' }, 'value')).toBeNull();
    expect(readNumber({ value: Number.NaN }, 'value')).toBeNull();
    expect(readNumber({ value: Number.POSITIVE_INFINITY }, 'value')).toBeNull();
    expect(readNumber({}, 'value')).toBeNull();
  });
});

describe('readBoolean', () => {
  it('returns booleans and null for every other value', () => {
    expect(readBoolean({ value: true }, 'value')).toBe(true);
    expect(readBoolean({ value: false }, 'value')).toBe(false);
    expect(readBoolean({ value: 'true' }, 'value')).toBeNull();
    expect(readBoolean({ value: 1 }, 'value')).toBeNull();
    expect(readBoolean({}, 'value')).toBeNull();
  });
});
