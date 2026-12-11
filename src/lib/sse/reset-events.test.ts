import { SSE_RESET_EVENT_TYPES, isSseResetEventType, resolveSseResetReason } from './reset-events';

describe('SSE reset event types', () => {
  it('covers the seven wholesale-reset signals from ISS-005', () => {
    expect(SSE_RESET_EVENT_TYPES).toEqual([
      'INITIAL_DISPLAY',
      'INITIAL_SNAPSHOT',
      'COLD_START',
      'REPLAY_GAP',
      'SERVER_RESTART',
      'CHANNEL_EVICTED',
      'WORK_DATE_ROLLOVER',
    ]);
  });

  it.each(SSE_RESET_EVENT_TYPES)('recognizes %s as a reset type', (eventType) => {
    expect(isSseResetEventType(eventType)).toBe(true);
  });

  it.each(['TICKET_CALLED', 'TICKET_SERVING', 'lobby-update', '', null, undefined, 7])(
    'rejects the non-reset value %p',
    (value) => {
      expect(isSseResetEventType(value)).toBe(false);
    }
  );
});

describe('resolveSseResetReason', () => {
  it('treats a reset-named event as a reset even without payload metadata', () => {
    expect(resolveSseResetReason('INITIAL_DISPLAY', null)).toBe('INITIAL_DISPLAY');
    expect(resolveSseResetReason('INITIAL_SNAPSHOT', {})).toBe('INITIAL_SNAPSHOT');
  });

  it('reads the reset reason from the payload for snapshot-named events', () => {
    expect(
      resolveSseResetReason('INITIAL_DISPLAY', {
        eventType: 'INITIAL_DISPLAY',
        reason: 'WORK_DATE_ROLLOVER',
      })
    ).toBe('WORK_DATE_ROLLOVER');
    expect(resolveSseResetReason('INITIAL_SNAPSHOT', { reason: 'REPLAY_GAP' })).toBe('REPLAY_GAP');
  });

  it('treats a delta-named event carrying a reset reason as a wholesale reset', () => {
    expect(
      resolveSseResetReason('lobby-update', {
        eventType: 'TICKET_CALLED',
        reason: 'SERVER_RESTART',
      })
    ).toBe('SERVER_RESTART');
  });

  it('treats the payload eventType as a reset signal for unnamed frames', () => {
    expect(resolveSseResetReason('message', { eventType: 'COLD_START' })).toBe('COLD_START');
  });

  it('leaves normal delta events untouched', () => {
    expect(
      resolveSseResetReason('TICKET_CALLED', {
        eventType: 'TICKET_CALLED',
        reason: null,
      })
    ).toBeNull();
    expect(resolveSseResetReason('TICKET_RECALLED', 'not-an-object')).toBeNull();
    expect(resolveSseResetReason('TICKET_SERVING', null)).toBeNull();
    expect(resolveSseResetReason('lobby-update', [])).toBeNull();
  });
});
