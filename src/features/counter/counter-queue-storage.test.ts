import {
  buildCounterStorageScope,
  clearCounterLocalClaim,
  COUNTER_CALL_LABELS_STORAGE_KEY,
  COUNTER_CLAIM_STORAGE_KEY,
  COUNTER_SERVICE_STORAGE_KEY,
  COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY,
  MAX_CALL_LABEL_LENGTH,
  MAX_RECENT_CALL_LABELS,
  normalizeCounterCallLabel,
  readCounterLocalClaim,
  readCounterShortcutsEnabled,
  readRecentCallLabels,
  readRememberedCounterService,
  rememberRecentCallLabel,
  writeCounterLocalClaim,
  writeCounterShortcutsEnabled,
  writeRememberedCounterService,
  type CounterKeyValueStorage,
} from './counter-queue-storage';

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

describe('counter queue localStorage utilities', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('builds a strict tenantCode:userId storage scope', () => {
    expect(buildCounterStorageScope('pk-alpha', 'user-1')).toBe('pk-alpha:user-1');
  });

  it('normalizes call labels by trimming and capping at 50 characters', () => {
    expect(normalizeCounterCallLabel('  Quầy 02  ')).toBe('Quầy 02');
    expect(normalizeCounterCallLabel('x'.repeat(80))).toHaveLength(MAX_CALL_LABEL_LENGTH);
    expect(normalizeCounterCallLabel('   ')).toBe('');
  });

  it('persists the last five unique non-empty call labels per tenant and user', () => {
    const storage = createMemoryStorage();

    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 01', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 02', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', '  ', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 03', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 04', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 05', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 06', storage);
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 02', storage);

    expect(readRecentCallLabels('pk-alpha', 'user-1', storage)).toEqual([
      'Quầy 02',
      'Quầy 06',
      'Quầy 05',
      'Quầy 04',
      'Quầy 03',
    ]);
    expect(MAX_RECENT_CALL_LABELS).toBe(5);
    expect(storage.data[COUNTER_CALL_LABELS_STORAGE_KEY]).toBeDefined();

    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'x'.repeat(60), storage)[0]).toHaveLength(
      MAX_CALL_LABEL_LENGTH
    );

    expect(readRecentCallLabels('pk-alpha', 'user-2', storage)).toEqual([]);
    expect(readRecentCallLabels('pk-beta', 'user-1', storage)).toEqual([]);
  });

  it('preserves other scoped entries when writing call labels, service memory, and claim', () => {
    const storage = createMemoryStorage();

    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 01', storage);
    rememberRecentCallLabel('pk-beta', 'user-2', 'Phòng 201', storage);
    writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1', storage);
    writeRememberedCounterService('pk-beta', 'user-2', 'svc-2', storage);
    writeCounterLocalClaim(
      'pk-alpha',
      'user-1',
      { ticketId: 't-1', counterStaffId: 'cs-1' },
      storage
    );
    writeCounterLocalClaim(
      'pk-beta',
      'user-2',
      { ticketId: 't-2', counterStaffId: 'cs-2' },
      storage
    );

    expect(readRecentCallLabels('pk-alpha', 'user-1', storage)).toEqual(['Quầy 01']);
    expect(readRecentCallLabels('pk-beta', 'user-2', storage)).toEqual(['Phòng 201']);
    expect(readRememberedCounterService('pk-alpha', 'user-1', storage)).toBe('svc-1');
    expect(readRememberedCounterService('pk-beta', 'user-2', storage)).toBe('svc-2');
    expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toEqual({
      ticketId: 't-1',
      counterStaffId: 'cs-1',
    });
    expect(readCounterLocalClaim('pk-beta', 'user-2', storage)).toEqual({
      ticketId: 't-2',
      counterStaffId: 'cs-2',
    });
  });

  it('reads, trims, and clears remembered services explicitly', () => {
    const storage = createMemoryStorage();

    expect(readRememberedCounterService('pk-alpha', 'user-1', storage)).toBeNull();
    writeRememberedCounterService('pk-alpha', 'user-1', '  svc-1  ', storage);
    expect(readRememberedCounterService('pk-alpha', 'user-1', storage)).toBe('svc-1');
    expect(storage.data[COUNTER_SERVICE_STORAGE_KEY]).toBe(
      JSON.stringify({ 'pk-alpha:user-1': 'svc-1' })
    );

    writeRememberedCounterService('pk-alpha', 'user-1', null, storage);
    expect(readRememberedCounterService('pk-alpha', 'user-1', storage)).toBeNull();
  });

  it('validates and clears local claims', () => {
    const storage = createMemoryStorage();

    expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toBeNull();
    writeCounterLocalClaim(
      'pk-alpha',
      'user-1',
      { ticketId: 't-1', counterStaffId: 'cs-1' },
      storage
    );
    expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toEqual({
      ticketId: 't-1',
      counterStaffId: 'cs-1',
    });
    expect(storage.data[COUNTER_CLAIM_STORAGE_KEY]).toBeDefined();

    writeCounterLocalClaim(
      'pk-alpha',
      'user-1',
      { ticketId: '  ', counterStaffId: 'cs-1' },
      storage
    );
    expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toBeNull();

    writeCounterLocalClaim(
      'pk-alpha',
      'user-1',
      { ticketId: 't-1', counterStaffId: 'cs-1' },
      storage
    );
    clearCounterLocalClaim('pk-alpha', 'user-1', storage);
    expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toBeNull();
  });

  it('persists shortcuts enabled preference per tenantCode:userId and defaults to true', () => {
    const storage = createMemoryStorage();

    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', storage)).toBe(true);

    writeCounterShortcutsEnabled('pk-alpha', 'user-1', false, storage);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', storage)).toBe(false);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-2', storage)).toBe(true);
    expect(readCounterShortcutsEnabled('pk-beta', 'user-1', storage)).toBe(true);
    expect(storage.data[COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY]).toBe(
      JSON.stringify({ 'pk-alpha:user-1': false })
    );

    writeCounterShortcutsEnabled('pk-alpha', 'user-1', true, storage);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', storage)).toBe(true);
  });

  it('returns safe defaults for corrupt, malformed, or non-object storage payloads', () => {
    const malformedValues: Array<[string, string]> = [
      ['not-json', 'invalid json'],
      ['array', '[]'],
      ['null', 'null'],
      ['number', '42'],
      ['bad-labels', JSON.stringify({ 'pk-alpha:user-1': ['  ', 5, 'Quầy 02', 'Quầy 02'] })],
      ['bad-service', JSON.stringify({ 'pk-alpha:user-1': 123 })],
      [
        'bad-claim',
        JSON.stringify({ 'pk-alpha:user-1': { ticketId: '', counterStaffId: 'cs-1' } }),
      ],
    ];

    for (const [key, raw] of malformedValues) {
      const storage = createMemoryStorage({
        [COUNTER_CALL_LABELS_STORAGE_KEY]: raw,
        [COUNTER_SERVICE_STORAGE_KEY]: raw,
        [COUNTER_CLAIM_STORAGE_KEY]: raw,
        [COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY]: raw,
      });

      expect(readRecentCallLabels('pk-alpha', 'user-1', storage)).toEqual(
        key === 'bad-labels' ? ['Quầy 02'] : []
      );
      expect(readRememberedCounterService('pk-alpha', 'user-1', storage)).toBeNull();
      expect(readCounterLocalClaim('pk-alpha', 'user-1', storage)).toBeNull();
      expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', storage)).toBe(true);
    }
  });

  it('falls back to the window localStorage by default and survives unavailable storage', () => {
    window.localStorage.setItem(
      COUNTER_CALL_LABELS_STORAGE_KEY,
      JSON.stringify({ 'pk-alpha:user-1': ['Quầy 01'] })
    );
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 01']);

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

    expect(readRecentCallLabels('pk-alpha', 'user-1', throwingStorage)).toEqual([]);
    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 09', throwingStorage)).toEqual([
      'Quầy 09',
    ]);
    expect(readRememberedCounterService('pk-alpha', 'user-1', throwingStorage)).toBeNull();
    expect(readCounterLocalClaim('pk-alpha', 'user-1', throwingStorage)).toBeNull();
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', throwingStorage)).toBe(true);
    expect(() =>
      writeCounterShortcutsEnabled('pk-alpha', 'user-1', false, throwingStorage)
    ).not.toThrow();
    expect(() =>
      writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1', throwingStorage)
    ).not.toThrow();
    expect(() =>
      writeCounterLocalClaim(
        'pk-alpha',
        'user-1',
        { ticketId: 't-1', counterStaffId: 'cs-1' },
        throwingStorage
      )
    ).not.toThrow();

    expect(readRecentCallLabels('pk-alpha', 'user-1', null)).toEqual([]);
    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 10', null)).toEqual(['Quầy 10']);
    expect(readRememberedCounterService('pk-alpha', 'user-1', null)).toBeNull();
    expect(readCounterLocalClaim('pk-alpha', 'user-1', null)).toBeNull();
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1', null)).toBe(true);
    expect(() => writeCounterShortcutsEnabled('pk-alpha', 'user-1', false, null)).not.toThrow();
    expect(() => writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1', null)).not.toThrow();
    expect(() =>
      writeCounterLocalClaim(
        'pk-alpha',
        'user-1',
        { ticketId: 't-1', counterStaffId: 'cs-1' },
        null
      )
    ).not.toThrow();
    expect(() => clearCounterLocalClaim('pk-alpha', 'user-1', null)).not.toThrow();
  });
});
