import { act, renderHook } from '@testing-library/react';

import { usePersistedRailCollapse } from './use-persisted-rail-collapse';

describe('usePersistedRailCollapse', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('defaults to expanded and toggles persisted state in localStorage', () => {
    const key = 'nt_test_rail_toggle';
    const eventName = 'nt-test-rail-toggle-event';

    const { result } = renderHook(() => usePersistedRailCollapse(key, eventName));
    expect(result.current.collapsed).toBe(false);

    act(() => {
      result.current.toggleCollapse();
    });
    expect(result.current.collapsed).toBe(true);
    expect(window.localStorage.getItem(key)).toBe('true');

    act(() => {
      result.current.toggleCollapse();
    });
    expect(result.current.collapsed).toBe(false);
    expect(window.localStorage.getItem(key)).toBe('false');
  });

  it('reads an existing persisted boolean from localStorage on mount', () => {
    const key = 'nt_test_rail_initial_true';
    const eventName = 'nt-test-rail-initial-true-event';
    window.localStorage.setItem(key, 'true');

    const { result } = renderHook(() => usePersistedRailCollapse(key, eventName));
    expect(result.current.collapsed).toBe(true);
  });

  it('synchronizes across hooks via custom event and cross-tab storage event', () => {
    const key = 'nt_test_rail_sync';
    const eventName = 'nt-test-rail-sync-event';

    const first = renderHook(() => usePersistedRailCollapse(key, eventName));
    const second = renderHook(() => usePersistedRailCollapse(key, eventName));

    act(() => {
      first.result.current.toggleCollapse();
    });
    expect(first.result.current.collapsed).toBe(true);
    expect(second.result.current.collapsed).toBe(true);

    act(() => {
      window.localStorage.setItem(key, 'false');
      window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'false' }));
    });
    expect(first.result.current.collapsed).toBe(false);
    expect(second.result.current.collapsed).toBe(false);

    act(() => {
      window.localStorage.setItem(key, 'true');
      window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated_key', newValue: 'true' }));
    });
    expect(first.result.current.collapsed).toBe(false);

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(first.result.current.collapsed).toBe(true);
  });

  it('isolates state per storageKey and falls back to in-memory Map when localStorage throws', () => {
    const alphaKey = 'nt_test_rail_memory_alpha';
    const betaKey = 'nt_test_rail_memory_beta';
    const eventName = 'nt-test-rail-memory-event';

    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    const alpha = renderHook(() => usePersistedRailCollapse(alphaKey, eventName));
    const beta = renderHook(() => usePersistedRailCollapse(betaKey, eventName));

    expect(alpha.result.current.collapsed).toBe(false);
    expect(beta.result.current.collapsed).toBe(false);

    act(() => {
      alpha.result.current.toggleCollapse();
    });
    expect(alpha.result.current.collapsed).toBe(true);
    expect(beta.result.current.collapsed).toBe(false);

    act(() => {
      alpha.result.current.toggleCollapse();
    });
    expect(alpha.result.current.collapsed).toBe(false);
  });
});
