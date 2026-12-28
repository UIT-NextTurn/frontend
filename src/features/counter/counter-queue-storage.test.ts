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
} from './counter-queue-storage';

describe('counter queue localStorage utilities', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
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
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 01');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 02');
    rememberRecentCallLabel('pk-alpha', 'user-1', '  ');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 03');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 04');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 05');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 06');
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 02');

    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual([
      'Quầy 02',
      'Quầy 06',
      'Quầy 05',
      'Quầy 04',
      'Quầy 03',
    ]);
    expect(MAX_RECENT_CALL_LABELS).toBe(5);
    expect(window.localStorage.getItem(COUNTER_CALL_LABELS_STORAGE_KEY)).not.toBeNull();

    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'x'.repeat(60))[0]).toHaveLength(
      MAX_CALL_LABEL_LENGTH
    );

    expect(readRecentCallLabels('pk-alpha', 'user-2')).toEqual([]);
    expect(readRecentCallLabels('pk-beta', 'user-1')).toEqual([]);
  });

  it('preserves other scoped entries when writing call labels, service memory, and claim', () => {
    rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 01');
    rememberRecentCallLabel('pk-beta', 'user-2', 'Phòng 201');
    writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1');
    writeRememberedCounterService('pk-beta', 'user-2', 'svc-2');
    writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: 't-1', counterStaffId: 'cs-1' });
    writeCounterLocalClaim('pk-beta', 'user-2', { ticketId: 't-2', counterStaffId: 'cs-2' });

    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 01']);
    expect(readRecentCallLabels('pk-beta', 'user-2')).toEqual(['Phòng 201']);
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBe('svc-1');
    expect(readRememberedCounterService('pk-beta', 'user-2')).toBe('svc-2');
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toEqual({
      ticketId: 't-1',
      counterStaffId: 'cs-1',
    });
    expect(readCounterLocalClaim('pk-beta', 'user-2')).toEqual({
      ticketId: 't-2',
      counterStaffId: 'cs-2',
    });
  });

  it('reads, trims, and clears remembered services explicitly', () => {
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
    writeRememberedCounterService('pk-alpha', 'user-1', '  svc-1  ');
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBe('svc-1');
    expect(window.localStorage.getItem(COUNTER_SERVICE_STORAGE_KEY)).toBe(
      JSON.stringify({ 'pk-alpha:user-1': 'svc-1' })
    );

    writeRememberedCounterService('pk-alpha', 'user-1', null);
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
  });

  it('validates and clears local claims', () => {
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
    writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: 't-1', counterStaffId: 'cs-1' });
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toEqual({
      ticketId: 't-1',
      counterStaffId: 'cs-1',
    });
    expect(window.localStorage.getItem(COUNTER_CLAIM_STORAGE_KEY)).not.toBeNull();

    writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: '  ', counterStaffId: 'cs-1' });
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();

    writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: 't-1', counterStaffId: 'cs-1' });
    clearCounterLocalClaim('pk-alpha', 'user-1');
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
  });

  it('persists shortcuts enabled preference per tenantCode:userId and defaults to true', () => {
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);

    writeCounterShortcutsEnabled('pk-alpha', 'user-1', false);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(false);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-2')).toBe(true);
    expect(readCounterShortcutsEnabled('pk-beta', 'user-1')).toBe(true);
    expect(window.localStorage.getItem(COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY)).toBe(
      JSON.stringify({ 'pk-alpha:user-1': false })
    );

    writeCounterShortcutsEnabled('pk-alpha', 'user-1', true);
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);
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
      window.localStorage.clear();
      window.localStorage.setItem(COUNTER_CALL_LABELS_STORAGE_KEY, raw);
      window.localStorage.setItem(COUNTER_SERVICE_STORAGE_KEY, raw);
      window.localStorage.setItem(COUNTER_CLAIM_STORAGE_KEY, raw);
      window.localStorage.setItem(COUNTER_SHORTCUTS_ENABLED_STORAGE_KEY, raw);

      expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(
        key === 'bad-labels' ? ['Quầy 02'] : []
      );
      expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
      expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
      expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);
    }
  });

  it('uses window localStorage and survives storage errors and unavailable storage', () => {
    window.localStorage.setItem(
      COUNTER_CALL_LABELS_STORAGE_KEY,
      JSON.stringify({ 'pk-alpha:user-1': ['Quầy 01'] })
    );
    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual(['Quầy 01']);

    const getItemSpy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual([]);
    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 09')).toEqual(['Quầy 09']);
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);
    expect(() => writeCounterShortcutsEnabled('pk-alpha', 'user-1', false)).not.toThrow();
    expect(() => writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1')).not.toThrow();
    expect(() =>
      writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: 't-1', counterStaffId: 'cs-1' })
    ).not.toThrow();

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();

    jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    expect(readRecentCallLabels('pk-alpha', 'user-1')).toEqual([]);
    expect(rememberRecentCallLabel('pk-alpha', 'user-1', 'Quầy 10')).toEqual(['Quầy 10']);
    expect(readRememberedCounterService('pk-alpha', 'user-1')).toBeNull();
    expect(readCounterLocalClaim('pk-alpha', 'user-1')).toBeNull();
    expect(readCounterShortcutsEnabled('pk-alpha', 'user-1')).toBe(true);
    expect(() => writeCounterShortcutsEnabled('pk-alpha', 'user-1', false)).not.toThrow();
    expect(() => writeRememberedCounterService('pk-alpha', 'user-1', 'svc-1')).not.toThrow();
    expect(() =>
      writeCounterLocalClaim('pk-alpha', 'user-1', { ticketId: 't-1', counterStaffId: 'cs-1' })
    ).not.toThrow();
    expect(() => clearCounterLocalClaim('pk-alpha', 'user-1')).not.toThrow();
  });
});
