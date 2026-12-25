import type { CounterBoardTicket } from './counter-snapshot.schema';

export type CounterShortcut = 'call-next' | 'recall' | 'serve' | 'complete' | 'no-show';

export const COUNTER_SHORTCUT_KEYS = {
  callNext: 'Alt+Enter',
  recall: 'Alt+R',
  serve: 'Alt+S',
  complete: 'Alt+C',
  noShow: 'Alt+N',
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
 * during key auto-repeat, IME composition, without the Alt modifier, with
 * other modifier keys held, or while focused on any interactive or editable
 * control. Matches `event.code` alongside `event.key` so macOS `Option`
 * composed characters resolve reliably.
 */
export function resolveCounterShortcut(
  event: CounterShortcutKeyEvent,
  activeElement: EventTarget | null = null
): CounterShortcut | null {
  if (event.isComposing === true || event.repeat === true) {
    return null;
  }
  if (event.altKey !== true || event.ctrlKey || event.metaKey || event.shiftKey) {
    return null;
  }
  const target = event.target ?? null;
  if (isInteractiveShortcutTarget(target) || isInteractiveShortcutTarget(activeElement)) {
    return null;
  }
  if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') {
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
      break;
  }
  switch (event.code) {
    case 'KeyR':
      return 'recall';
    case 'KeyS':
      return 'serve';
    case 'KeyC':
      return 'complete';
    case 'KeyN':
      return 'no-show';
    default:
      return null;
  }
}

export type ServingShortcutTarget =
  { kind: 'target'; ticket: CounterBoardTicket } | { kind: 'ambiguous' } | { kind: 'none' };

/**
 * Resolves the `Alt+C` complete shortcut target: the sole SERVING card, an
 * explicitly selected SERVING card, or a focused SERVING card when multiple
 * cards are present. Never guesses between multiple SERVING cards.
 */
export function resolveServingShortcutTarget(
  servingTickets: CounterBoardTicket[],
  focusedTicketId: string | null,
  selectedTicketId: string | null = null
): ServingShortcutTarget {
  const serving = servingTickets.filter((ticket) => ticket.status === 'SERVING');
  if (serving.length === 0) {
    return { kind: 'none' };
  }
  if (serving.length === 1) {
    return { kind: 'target', ticket: serving[0] };
  }
  const selected = selectedTicketId
    ? serving.find((ticket) => ticket.id === selectedTicketId)
    : undefined;
  if (selected) {
    return { kind: 'target', ticket: selected };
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
