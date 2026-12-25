import type { CounterBoardTicket } from './counter-snapshot.schema';
import {
  getFocusedServingTicketId,
  isEditableShortcutTarget,
  isInteractiveShortcutTarget,
  resolveCounterShortcut,
  resolveServingShortcutTarget,
} from './counter-keyboard-shortcuts';

function makeTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: null,
    customerPhone: null,
    status: 'SERVING',
    priorityScore: 0,
    waitingMinutes: 0,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    callEligible: null,
    callIneligibilityReason: null,
    ...overrides,
  };
}

describe('counter keyboard shortcuts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('treats input, textarea, select, and contenteditable descendants as editable targets', () => {
    expect(isEditableShortcutTarget(null)).toBe(false);
    expect(isEditableShortcutTarget(window)).toBe(false);

    const div = document.createElement('div');
    expect(isEditableShortcutTarget(div)).toBe(false);

    for (const tag of ['input', 'textarea', 'select']) {
      const element = document.createElement(tag);
      document.body.appendChild(element);
      expect(isEditableShortcutTarget(element)).toBe(true);
    }

    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    const child = document.createElement('span');
    editor.appendChild(child);
    document.body.appendChild(editor);
    expect(isEditableShortcutTarget(editor)).toBe(true);
    expect(isEditableShortcutTarget(child)).toBe(true);
  });

  it('treats interactive controls as targets that own native keyboard activation', () => {
    expect(isInteractiveShortcutTarget(null)).toBe(false);
    expect(isInteractiveShortcutTarget(window)).toBe(false);

    const div = document.createElement('div');
    document.body.appendChild(div);
    expect(isInteractiveShortcutTarget(div)).toBe(false);

    const button = document.createElement('button');
    const buttonChild = document.createElement('span');
    button.appendChild(buttonChild);
    document.body.appendChild(button);
    expect(isInteractiveShortcutTarget(button)).toBe(true);
    expect(isInteractiveShortcutTarget(buttonChild)).toBe(true);

    const link = document.createElement('a');
    link.setAttribute('href', '/counter');
    document.body.appendChild(link);
    expect(isInteractiveShortcutTarget(link)).toBe(true);

    for (const role of [
      'button',
      'tab',
      'link',
      'menuitem',
      'checkbox',
      'switch',
      'option',
      'radio',
    ]) {
      const element = document.createElement('div');
      element.setAttribute('role', role);
      document.body.appendChild(element);
      expect(isInteractiveShortcutTarget(element)).toBe(true);
    }

    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(isInteractiveShortcutTarget(input)).toBe(true);
  });

  it('requires Alt modifier and maps Alt+Enter, Alt+R, Alt+S, Alt+C, and Alt+N including macOS Option codes', () => {
    const target = document.createElement('div');

    // Bare keys without Alt must return null.
    expect(resolveCounterShortcut({ key: 'Enter', code: 'Enter', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'Enter', code: 'NumpadEnter', target })).toBeNull();
    expect(resolveCounterShortcut({ key: ' ', code: 'Space', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'r', code: 'KeyR', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'R', code: 'KeyR', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 's', code: 'KeyS', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'c', code: 'KeyC', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'n', code: 'KeyN', target })).toBeNull();

    // Alt combinations resolve case-insensitively on non-interactive targets.
    expect(resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, target })).toBe(
      'call-next'
    );
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'NumpadEnter', altKey: true, target })
    ).toBe('call-next');
    expect(resolveCounterShortcut({ key: '', code: 'NumpadEnter', altKey: true, target })).toBe(
      'call-next'
    );
    expect(resolveCounterShortcut({ key: 'Enter', altKey: true, target })).toBe('call-next');
    expect(resolveCounterShortcut({ key: 'r', altKey: true, target })).toBe('recall');
    expect(resolveCounterShortcut({ key: 'R', altKey: true, target })).toBe('recall');
    expect(resolveCounterShortcut({ key: 's', altKey: true, target })).toBe('serve');
    expect(resolveCounterShortcut({ key: 'S', altKey: true, target })).toBe('serve');
    expect(resolveCounterShortcut({ key: 'c', altKey: true, target })).toBe('complete');
    expect(resolveCounterShortcut({ key: 'C', altKey: true, target })).toBe('complete');
    expect(resolveCounterShortcut({ key: 'n', altKey: true, target })).toBe('no-show');
    expect(resolveCounterShortcut({ key: 'N', altKey: true, target })).toBe('no-show');

    // macOS Option produces composed Unicode characters or Dead keys; event.code still resolves.
    expect(resolveCounterShortcut({ key: '®', code: 'KeyR', altKey: true, target })).toBe('recall');
    expect(resolveCounterShortcut({ key: 'ß', code: 'KeyS', altKey: true, target })).toBe('serve');
    expect(resolveCounterShortcut({ key: 'ç', code: 'KeyC', altKey: true, target })).toBe(
      'complete'
    );
    expect(resolveCounterShortcut({ key: 'Dead', code: 'KeyN', altKey: true, target })).toBe(
      'no-show'
    );

    // Alt+Space is OS/browser-reserved and must be ignored.
    expect(resolveCounterShortcut({ key: ' ', code: 'Space', altKey: true, target })).toBeNull();
    expect(
      resolveCounterShortcut({ key: '\u00A0', code: 'Space', altKey: true, target })
    ).toBeNull();
    expect(resolveCounterShortcut({ key: 'Escape', altKey: true, target })).toBeNull();
  });

  it('ignores IME composition, extra modifiers, key repeat, and all editable or interactive focus targets', () => {
    const target = document.createElement('div');
    expect(
      resolveCounterShortcut({ key: 's', altKey: true, isComposing: true, target })
    ).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, repeat: true, target })).toBeNull();
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, repeat: true, target })
    ).toBeNull();
    expect(
      resolveCounterShortcut({
        key: 'Enter',
        code: 'NumpadEnter',
        altKey: true,
        repeat: true,
        target,
      })
    ).toBeNull();

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey'] as const) {
      expect(
        resolveCounterShortcut({ key: 's', altKey: true, [modifier]: true, target })
      ).toBeNull();
    }

    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(resolveCounterShortcut({ key: 's', altKey: true, target: input })).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, target }, input)).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, target })).toBe('serve');

    const button = document.createElement('button');
    document.body.appendChild(button);
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, target: button })
    ).toBeNull();
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, target }, button)
    ).toBeNull();
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'NumpadEnter', altKey: true, target: button })
    ).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, target: button })).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, target }, button)).toBeNull();
    expect(resolveCounterShortcut({ key: 'r', altKey: true, target: button })).toBeNull();
    expect(resolveCounterShortcut({ key: 'c', altKey: true, target: button })).toBeNull();
    expect(resolveCounterShortcut({ key: 'n', altKey: true, target: button })).toBeNull();

    const link = document.createElement('a');
    link.setAttribute('href', '/counter');
    document.body.appendChild(link);
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, target: link })
    ).toBeNull();
    expect(resolveCounterShortcut({ key: 's', altKey: true, target: link })).toBeNull();

    const tab = document.createElement('div');
    tab.setAttribute('role', 'tab');
    document.body.appendChild(tab);
    expect(
      resolveCounterShortcut({ key: 'Enter', code: 'Enter', altKey: true, target: tab })
    ).toBeNull();
    expect(resolveCounterShortcut({ key: 'c', altKey: true, target: tab })).toBeNull();
  });

  it('resolves the sole SERVING card, an explicitly selected SERVING card, or a focused SERVING card', () => {
    const first = makeTicket({ id: 't-1', ticketCode: 'C-001' });
    const second = makeTicket({ id: 't-2', ticketCode: 'C-002' });
    const calling = makeTicket({ id: 't-3', ticketCode: 'B-001', status: 'CALLING' });

    expect(resolveServingShortcutTarget([], null)).toEqual({ kind: 'none' });
    expect(resolveServingShortcutTarget([calling], 't-3', 't-3')).toEqual({ kind: 'none' });
    expect(resolveServingShortcutTarget([first], null)).toEqual({ kind: 'target', ticket: first });
    expect(resolveServingShortcutTarget([first, second], 't-2')).toEqual({
      kind: 'target',
      ticket: second,
    });
    expect(resolveServingShortcutTarget([first, second], null, 't-1')).toEqual({
      kind: 'target',
      ticket: first,
    });
    expect(resolveServingShortcutTarget([first, second], 't-2', 't-1')).toEqual({
      kind: 'target',
      ticket: first,
    });
    expect(resolveServingShortcutTarget([first, second], 't-2', 't-stale')).toEqual({
      kind: 'target',
      ticket: second,
    });
    expect(resolveServingShortcutTarget([first, second], null, 't-stale')).toEqual({
      kind: 'ambiguous',
    });
    expect(resolveServingShortcutTarget([first, second], null)).toEqual({ kind: 'ambiguous' });
    expect(resolveServingShortcutTarget([first, second], 't-missing')).toEqual({
      kind: 'ambiguous',
    });
  });

  it('reads the focused serving ticket id from the active element ancestry', () => {
    expect(getFocusedServingTicketId(null)).toBeNull();

    const page = document.createElement('div');
    document.body.appendChild(page);
    expect(getFocusedServingTicketId(page)).toBeNull();

    const card = document.createElement('div');
    card.setAttribute('data-card-status', 'SERVING');
    card.setAttribute('data-ticket-id', 't-serve-1');
    const button = document.createElement('button');
    card.appendChild(button);
    page.appendChild(card);

    expect(getFocusedServingTicketId(card)).toBe('t-serve-1');
    expect(getFocusedServingTicketId(button)).toBe('t-serve-1');
  });
});
