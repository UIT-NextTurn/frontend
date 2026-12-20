import type { CounterBoardTicket } from './counter-snapshot.schema';
import {
  getFocusedServingTicketId,
  isEditableShortcutTarget,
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

  it('maps Space, R, S, C, and N case-insensitively', () => {
    const target = document.createElement('div');
    expect(resolveCounterShortcut({ key: ' ', code: 'Space', target })).toBe('call-next');
    expect(resolveCounterShortcut({ key: 'x', code: 'Space', target })).toBe('call-next');
    expect(resolveCounterShortcut({ key: 'r', target })).toBe('recall');
    expect(resolveCounterShortcut({ key: 'R', target })).toBe('recall');
    expect(resolveCounterShortcut({ key: 's', target })).toBe('serve');
    expect(resolveCounterShortcut({ key: 'S', target })).toBe('serve');
    expect(resolveCounterShortcut({ key: 'c', target })).toBe('complete');
    expect(resolveCounterShortcut({ key: 'C', target })).toBe('complete');
    expect(resolveCounterShortcut({ key: 'n', target })).toBe('no-show');
    expect(resolveCounterShortcut({ key: 'N', target })).toBe('no-show');
    expect(resolveCounterShortcut({ key: 'Enter', target })).toBeNull();
    expect(resolveCounterShortcut({ key: 'Escape', target })).toBeNull();
  });

  it('ignores IME composition, modifiers, and editable focus targets', () => {
    const target = document.createElement('div');
    expect(resolveCounterShortcut({ key: 's', isComposing: true, target })).toBeNull();

    for (const modifier of ['ctrlKey', 'altKey', 'metaKey', 'shiftKey'] as const) {
      expect(resolveCounterShortcut({ key: 's', [modifier]: true, target })).toBeNull();
    }

    const input = document.createElement('input');
    document.body.appendChild(input);
    expect(resolveCounterShortcut({ key: 's', target: input })).toBeNull();
    expect(resolveCounterShortcut({ key: 's', target }, input)).toBeNull();
    expect(resolveCounterShortcut({ key: 's', target })).toBe('serve');
  });

  it('resolves the sole SERVING card, or an explicitly focused SERVING card', () => {
    const first = makeTicket({ id: 't-1', ticketCode: 'C-001' });
    const second = makeTicket({ id: 't-2', ticketCode: 'C-002' });
    const calling = makeTicket({ id: 't-3', ticketCode: 'B-001', status: 'CALLING' });

    expect(resolveServingShortcutTarget([], null)).toEqual({ kind: 'none' });
    expect(resolveServingShortcutTarget([calling], 't-3')).toEqual({ kind: 'none' });
    expect(resolveServingShortcutTarget([first], null)).toEqual({ kind: 'target', ticket: first });
    expect(resolveServingShortcutTarget([first, second], 't-2')).toEqual({
      kind: 'target',
      ticket: second,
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
