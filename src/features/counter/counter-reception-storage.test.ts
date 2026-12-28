import {
  COUNTER_RECEPTION_POINT_STORAGE_KEY,
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';

describe('counter reception storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('persists the selected Reception Point per tenantCode:userId', () => {
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();
    writeRememberedReceptionPointId('pk-alpha', 'user-1', '  rp-1  ');
    writeRememberedReceptionPointId('pk-beta', 'user-2', 'rp-2');

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBe('rp-1');
    expect(readRememberedReceptionPointId('pk-beta', 'user-2')).toBe('rp-2');
    expect(readRememberedReceptionPointId('pk-alpha', 'user-2')).toBeNull();
    expect(readRememberedReceptionPointId('pk-beta', 'user-1')).toBeNull();
    expect(window.localStorage.getItem(COUNTER_RECEPTION_POINT_STORAGE_KEY)).toBe(
      JSON.stringify({ 'pk-alpha:user-1': 'rp-1', 'pk-beta:user-2': 'rp-2' })
    );
  });

  it('clears the remembered Reception Point when given null or blank input', () => {
    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1');
    writeRememberedReceptionPointId('pk-alpha', 'user-1', '   ');
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();

    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1');
    writeRememberedReceptionPointId('pk-alpha', 'user-1', null);
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();
  });

  it('returns null for corrupt, non-object, or non-string stored payloads', () => {
    for (const raw of [
      'not-json',
      '[]',
      'null',
      '42',
      JSON.stringify({ 'pk-alpha:user-1': 7 }),
      JSON.stringify({ 'pk-alpha:user-1': '   ' }),
    ]) {
      window.localStorage.setItem(COUNTER_RECEPTION_POINT_STORAGE_KEY, raw);
      expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();
    }
  });

  it('uses window localStorage and survives unavailable storage', () => {
    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1');
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBe('rp-1');

    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();
    expect(() => writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-2')).not.toThrow();

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();

    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBeNull();
    expect(() => writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-2')).not.toThrow();
  });

  it('handles storage write failures and unavailable window dispatch gracefully', () => {
    expect(() => writeRememberedReceptionPointId('pk-alpha', 'user-1', null)).not.toThrow();

    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1')).not.toThrow();
  });
});
