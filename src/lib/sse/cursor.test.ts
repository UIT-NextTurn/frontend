import { didBootIdChange, parseSseCursor, shouldDropSseEvent } from './cursor';

describe('parseSseCursor', () => {
  it('parses the canonical <bootId>.<sequence> cursor format', () => {
    expect(parseSseCursor('90664656.42')).toEqual({ bootId: '90664656', sequence: 42 });
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    '90664656',
    '.42',
    '90664656.',
    '90664656.-1',
    '90664656.1e3',
    '90664656.4.2',
    'boot.999999999999999999999',
  ])('returns null for the unparseable cursor %p', (raw) => {
    expect(parseSseCursor(raw)).toBeNull();
  });

  it('rejects a boot id that contains the separator', () => {
    expect(parseSseCursor('boot.segment.7')).toBeNull();
  });
});

describe('shouldDropSseEvent', () => {
  it('drops an exact duplicate id for the same boot id', () => {
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, 'boot.5')).toBe(true);
  });

  it('drops a stale sequence only while the boot id matches', () => {
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, 'boot.4')).toBe(true);
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, 'other.4')).toBe(false);
  });

  it('accepts a forward sequence for the same boot id', () => {
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, 'boot.6')).toBe(false);
  });

  it('accepts any event when no cursor is tracked yet', () => {
    expect(shouldDropSseEvent(null, 'boot.1')).toBe(false);
  });

  it('accepts unparseable event ids instead of guessing', () => {
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, 'legacy-id')).toBe(false);
    expect(shouldDropSseEvent({ bootId: 'boot', sequence: 5 }, '')).toBe(false);
  });
});

describe('didBootIdChange', () => {
  it('detects a changed boot id', () => {
    expect(didBootIdChange({ bootId: 'boot', sequence: 5 }, 'other.1')).toBe(true);
  });

  it('reports no change for the same boot id or a missing cursor', () => {
    expect(didBootIdChange({ bootId: 'boot', sequence: 5 }, 'boot.9')).toBe(false);
    expect(didBootIdChange(null, 'boot.1')).toBe(false);
    expect(didBootIdChange({ bootId: 'boot', sequence: 5 }, '')).toBe(false);
  });
});
