import type { CounterBoardTicket } from './counter-snapshot.schema';

export type CounterShortcut = 'call-next' | 'recall' | 'serve' | 'complete' | 'no-show';

export const COUNTER_SHORTCUT_KEYS = {
  callNext: 'Space',
  recall: 'R',
  serve: 'S',
  complete: 'C',
  noShow: 'N',
} as const;

export interface CounterShortcutKeyEvent {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  target?: EventTarget | null;
}

const EDITABLE_SHORTCUT_SELECTOR = 'input, textarea, select, [contenteditable]';
const INTERACTIVE_SHORTCUT_SELECTOR = `${EDITABLE_SHORTCUT_SELECTOR}, button, a[href], summary, [role='button'], [role='tab'], [role='link'], [role='menuitem'], [role='checkbox'], [role='switch'], [role='option'], [role='radio']`;

/**
 * Returns true when the target is one of the editable elements that must
 * suppress single-key workstation shortcuts.
 */
export function isEditableShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return target.closest(EDITABLE_SHORTCUT_SELECTOR) !== null;
}

/**
 * Returns true when the target is an interactive control that owns its own
 * keyboard activation semantics (for example Space/Enter on buttons or links),
 * so global workstation shortcuts must not hijack it.
 */
export function isInteractiveShortcutTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return target.closest(INTERACTIVE_SHORTCUT_SELECTOR) !== null;
}

/**
 * Resolves a keyboard event into one of the workstation shortcuts, or null
 * during key auto-repeat, IME composition, with modifier keys, or inside
 * editable controls. `Space` is also suppressed on interactive controls so it
 * never hijacks native button/link/tab activation, while letter shortcuts stay
 * available on focused non-text controls.
 */
export function resolveCounterShortcut(
  event: CounterShortcutKeyEvent,
  activeElement: EventTarget | null = null
): CounterShortcut | null {
  if (event.isComposing === true || event.repeat === true) {
    return null;
  }
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
    return null;
  }
  const target = event.target ?? null;
  if (isEditableShortcutTarget(target) || isEditableShortcutTarget(activeElement)) {
    return null;
  }
  if (event.key === ' ' || event.code === 'Space') {
    if (isInteractiveShortcutTarget(target) || isInteractiveShortcutTarget(activeElement)) {
      return null;
    }
    return 'call-next';
  }
  switch (event.key.toLowerCase()) {
    case 'r':
      return 'recall';
    case 's':
      return 'serve';
    case 'c':
      return 'complete';
    case 'n':
      return 'no-show';
    default:
      return null;
  }
}

export type ServingShortcutTarget =
  { kind: 'target'; ticket: CounterBoardTicket } | { kind: 'ambiguous' } | { kind: 'none' };

/**
 * Resolves the `C` complete shortcut target: the sole SERVING card, or an
 * explicitly focused SERVING card when multiple cards are present. Never
 * guesses between multiple SERVING cards.
 */
export function resolveServingShortcutTarget(
  servingTickets: CounterBoardTicket[],
  focusedTicketId: string | null
): ServingShortcutTarget {
  const serving = servingTickets.filter((ticket) => ticket.status === 'SERVING');
  if (serving.length === 0) {
    return { kind: 'none' };
  }
  if (serving.length === 1) {
    return { kind: 'target', ticket: serving[0] };
  }
  const focused = focusedTicketId
    ? serving.find((ticket) => ticket.id === focusedTicketId)
    : undefined;
  if (focused) {
    return { kind: 'target', ticket: focused };
  }
  return { kind: 'ambiguous' };
}

/**
 * Reads the focused SERVING card's ticket id from the active element or its
 * ancestor card.
 */
export function getFocusedServingTicketId(activeElement: Element | null): string | null {
  const card = activeElement?.closest('[data-card-status="SERVING"]');
  return card ? card.getAttribute('data-ticket-id') : null;
}
