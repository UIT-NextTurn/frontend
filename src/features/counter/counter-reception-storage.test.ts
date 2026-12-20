import {
  COUNTER_RECEPTION_POINT_STORAGE_KEY,
  readRememberedReceptionPointId,
  writeRememberedReceptionPointId,
} from './counter-reception-storage';
import type { CounterKeyValueStorage } from './counter-queue-storage';

function createMemoryStorage(initial: Record<string, string> = {}): CounterKeyValueStorage & {
  data: Record<string, string>;
} {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? (data[key] ?? null) : null;
    },
    setItem(key, value) {
      data[key] = value;
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

describe('counter reception storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists the selected Reception Point per tenantCode:userId', () => {
    const storage = createMemoryStorage();

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', storage)).toBeNull();
    writeRememberedReceptionPointId('pk-alpha', 'user-1', '  rp-1  ', storage);
    writeRememberedReceptionPointId('pk-beta', 'user-2', 'rp-2', storage);

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', storage)).toBe('rp-1');
    expect(readRememberedReceptionPointId('pk-beta', 'user-2', storage)).toBe('rp-2');
    expect(readRememberedReceptionPointId('pk-alpha', 'user-2', storage)).toBeNull();
    expect(readRememberedReceptionPointId('pk-beta', 'user-1', storage)).toBeNull();
    expect(storage.data[COUNTER_RECEPTION_POINT_STORAGE_KEY]).toBe(
      JSON.stringify({ 'pk-alpha:user-1': 'rp-1', 'pk-beta:user-2': 'rp-2' })
    );
  });

  it('clears the remembered Reception Point when given null or blank input', () => {
    const storage = createMemoryStorage();

    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1', storage);
    writeRememberedReceptionPointId('pk-alpha', 'user-1', '   ', storage);
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', storage)).toBeNull();

    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1', storage);
    writeRememberedReceptionPointId('pk-alpha', 'user-1', null, storage);
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', storage)).toBeNull();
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
      const storage = createMemoryStorage({ [COUNTER_RECEPTION_POINT_STORAGE_KEY]: raw });
      expect(readRememberedReceptionPointId('pk-alpha', 'user-1', storage)).toBeNull();
    }
  });

  it('falls back to window localStorage and survives unavailable storage', () => {
    writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1');
    expect(readRememberedReceptionPointId('pk-alpha', 'user-1')).toBe('rp-1');

    const throwingStorage: CounterKeyValueStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('SecurityError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', throwingStorage)).toBeNull();
    expect(() =>
      writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-2', throwingStorage)
    ).not.toThrow();

    expect(readRememberedReceptionPointId('pk-alpha', 'user-1', null)).toBeNull();
    expect(() => writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-2', null)).not.toThrow();
  });

  it('handles storage write failures and unavailable window dispatch gracefully', () => {
    const storage = createMemoryStorage();
    expect(() =>
      writeRememberedReceptionPointId('pk-alpha', 'user-1', null, storage)
    ).not.toThrow();

    const throwingWrite: CounterKeyValueStorage = {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error('QuotaExceeded');
      },
      removeItem() {
        throw new Error('QuotaExceeded');
      },
    };
    expect(() =>
      writeRememberedReceptionPointId('pk-alpha', 'user-1', 'rp-1', throwingWrite)
    ).not.toThrow();
  });
});
