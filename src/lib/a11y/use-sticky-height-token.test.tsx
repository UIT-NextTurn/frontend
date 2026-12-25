import { act, render } from '@testing-library/react';
import { useRef } from 'react';

import { useStickyHeightToken, type UseStickyHeightTokenOptions } from './use-sticky-height-token';

function StickyProbe({
  cssVarName,
  options,
}: {
  cssVarName: string;
  options?: UseStickyHeightTokenOptions;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useStickyHeightToken(ref, cssVarName, options);
  return <div ref={ref} data-testid="sticky-probe" />;
}

describe('useStickyHeightToken', () => {
  const originalResizeObserver = global.ResizeObserver;

  afterEach(() => {
    document.documentElement.style.removeProperty('--nt-test-sticky-height');
    global.ResizeObserver = originalResizeObserver;
    jest.restoreAllMocks();
  });

  it('sets the fallback value when measured height is 0 and cleans up on unmount', () => {
    const { unmount } = render(
      <StickyProbe
        cssVarName="--nt-test-sticky-height"
        options={{ fallback: '5.5rem', extraPx: 8 }}
      />
    );

    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe(
      '5.5rem'
    );

    unmount();

    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe('');
  });

  it('syncs measured height plus extraPx and reacts to ResizeObserver updates', () => {
    let observerCallback: ResizeObserverCallback | null = null;
    const disconnect = jest.fn();
    const observe = jest.fn();

    global.ResizeObserver = jest.fn().mockImplementation((callback: ResizeObserverCallback) => {
      observerCallback = callback;
      return { observe, disconnect, unobserve: jest.fn() };
    }) as unknown as typeof ResizeObserver;

    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 390,
      height: 63.2,
      top: 0,
      left: 0,
      bottom: 63.2,
      right: 390,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const { unmount } = render(
      <StickyProbe cssVarName="--nt-test-sticky-height" options={{ extraPx: 8 }} />
    );

    expect(observe).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe('72px');

    act(() => {
      observerCallback?.(
        [
          {
            borderBoxSize: [{ blockSize: 112.4, inlineSize: 390 }],
            contentRect: { height: 112.4 },
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver
      );
    });

    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe(
      '121px'
    );

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe('');
  });

  it('does not write the custom property when enabled is false', () => {
    render(
      <StickyProbe
        cssVarName="--nt-test-sticky-height"
        options={{ fallback: '4rem', enabled: false }}
      />
    );

    expect(document.documentElement.style.getPropertyValue('--nt-test-sticky-height')).toBe('');
  });
});
