export type FocusRingTone = 'default' | 'inverse' | 'platform' | 'danger';

const FOCUS_RING_TONE_CLASS: Record<FocusRingTone, string> = {
  default: 'focus-visible:outline-nt-focus-ring',
  inverse: 'focus-visible:outline-nt-focus-ring-inverse',
  platform: 'focus-visible:outline-nt-focus-ring-platform',
  danger: 'focus-visible:outline-nt-focus-ring-danger',
};

/**
 * Shared opaque 2px offset keyboard focus outline geometry (WCAG 2.2 G195 / SC 1.4.11).
 * Preserves CSS `outline` for Windows High Contrast Mode instead of stripping outlines
 * for translucent `box-shadow` rings (avoiding WCAG 2.2 Failure F78).
 */
export const FOCUS_RING_BASE = 'focus-visible:outline-2 focus-visible:outline-offset-2';

/**
 * Returns opaque `:focus-visible` outline utility classes mapped to the
 * `--nt-focus-ring*` tokens declared in `src/app/globals.css`.
 */
export function focusRing(tone: FocusRingTone = 'default'): string {
  return `${FOCUS_RING_BASE} ${FOCUS_RING_TONE_CLASS[tone]}`;
}

/**
 * Opaque `:focus-visible` outline helper for stretched-link cards whose `::after`
 * pseudo-element covers the full card hitbox. Uses `outline-transparent` on the
 * inner link rather than `outline-none` so forced-colors outlines remain intact.
 */
export const FOCUS_RING_AFTER_DEFAULT =
  'focus-visible:outline-transparent focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-nt-focus-ring';
