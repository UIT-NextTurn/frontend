import { type RefObject, useEffect } from 'react';

const DOM_DELTA_LINE = 1;
const DOM_DELTA_PAGE = 2;
const WHEEL_LINE_HEIGHT_PX = 32;
const FALLBACK_PAGE_SIZE_PX = 100;
const SCROLL_BOUNDARY_EPSILON = 0.5;

/**
 * Normalizes a `WheelEvent` delta into CSS pixels based on `deltaMode`
 * (`DOM_DELTA_PIXEL`, `DOM_DELTA_LINE`, or `DOM_DELTA_PAGE`).
 */
export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === DOM_DELTA_LINE) {
    return delta * WHEEL_LINE_HEIGHT_PX;
  }
  if (deltaMode === DOM_DELTA_PAGE) {
    return delta * (pageSize > 0 ? pageSize : FALLBACK_PAGE_SIZE_PX);
  }
  return delta;
}

/**
 * Translates a vertical mouse-wheel gesture into horizontal scrolling on `element`
 * when `element` overflows horizontally and can still scroll in the requested direction.
 *
 * Returns `true` when the event was handled and `preventDefault()` was called;
 * returns `false` when the event should remain unhandled (e.g. zoom gestures,
 * native horizontal trackpad gestures, no horizontal overflow, or already at
 * the start/end horizontal boundary so vertical scroll chains to the viewport).
 */
export function handleHorizontalWheelEvent(element: HTMLElement, event: WheelEvent): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) {
    return false;
  }

  const maxScrollLeft = element.scrollWidth - element.clientWidth;
  if (maxScrollLeft <= SCROLL_BOUNDARY_EPSILON) {
    return false;
  }

  if (event.deltaY === 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
    return false;
  }

  const deltaPx = normalizeWheelDelta(event.deltaY, event.deltaMode, element.clientWidth);
  if (deltaPx === 0) {
    return false;
  }

  const currentScrollLeft = element.scrollLeft;
  const atLeftEdge = currentScrollLeft <= SCROLL_BOUNDARY_EPSILON;
  const atRightEdge = currentScrollLeft >= maxScrollLeft - SCROLL_BOUNDARY_EPSILON;

  if ((deltaPx < 0 && atLeftEdge) || (deltaPx > 0 && atRightEdge)) {
    return false;
  }

  const nextScrollLeft = Math.max(0, Math.min(maxScrollLeft, currentScrollLeft + deltaPx));
  if (nextScrollLeft === currentScrollLeft) {
    return false;
  }

  element.scrollLeft = nextScrollLeft;
  event.preventDefault();
  return true;
}

/**
 * Attaches a non-passive `wheel` listener to a horizontal scroll container so
 * vertical mouse-wheel scrolling translates into horizontal scrolling when
 * overflowing, while preserving native trackpad gestures, zoom, and vertical
 * scroll chaining at the boundaries.
 */
export function useHorizontalWheelScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }

    const onWheel = (event: WheelEvent) => {
      handleHorizontalWheelEvent(element, event);
    };

    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      element.removeEventListener('wheel', onWheel);
    };
  }, [ref]);
}
