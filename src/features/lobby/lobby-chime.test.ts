import {
  LOBBY_CHIME_COALESCE_MS,
  LobbyChimeController,
  type WebAudioContextLike,
} from './lobby-chime';

function createFakeAudioContext(initialState: 'suspended' | 'running' = 'suspended') {
  let state = initialState;
  const frequencies: number[] = [];

  const context: WebAudioContextLike = {
    get state() {
      return state;
    },
    currentTime: 0,
    destination: {},
    resume: jest.fn(async () => {
      state = 'running';
    }),
    createOscillator: () => ({
      type: 'sine',
      frequency: {
        setValueAtTime: (value: number) => {
          frequencies.push(value);
        },
      },
      connect: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
    }),
    createGain: () => ({
      gain: {
        setValueAtTime: jest.fn(),
        exponentialRampToValueAtTime: jest.fn(),
      },
      connect: jest.fn(),
    }),
    close: jest.fn(async () => {}),
  };

  return { context, frequencies };
}

describe('LobbyChimeController', () => {
  it('requires explicit unlock, plays distinct tones for called vs recalled, and coalesces within 1.5s', async () => {
    let nowMs = 10_000;
    const { context, frequencies } = createFakeAudioContext('suspended');
    const controller = new LobbyChimeController({
      createAudioContext: () => context,
      now: () => nowMs,
    });

    // Muted until unlock
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_CALLED',
        isReset: false,
        lastEventId: 'evt-0',
      })
    ).toBeNull();

    await expect(controller.unlock()).resolves.toBe(true);
    expect(controller.isUnlocked()).toBe(true);

    // Plays called chime (2 tones)
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_CALLED',
        isReset: false,
        lastEventId: 'evt-1',
      })
    ).toBe('called');
    expect(frequencies).toHaveLength(2);

    // Coalesced within 1.5s
    nowMs += LOBBY_CHIME_COALESCE_MS - 100;
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_RECALLED',
        isReset: false,
        lastEventId: 'evt-2',
      })
    ).toBeNull();

    // After 1.5s, plays recalled chime (3 tones)
    nowMs += 200;
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_RECALLED',
        isReset: false,
        lastEventId: 'evt-3',
      })
    ).toBe('recalled');
    expect(frequencies).toHaveLength(5);

    // Duplicate lastEventId never chimes again
    nowMs += 5_000;
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_RECALLED',
        isReset: false,
        lastEventId: 'evt-3',
      })
    ).toBeNull();
  });

  it('clears the ledger without chiming on reset events such as INITIAL_DISPLAY and WORK_DATE_ROLLOVER', async () => {
    let nowMs = 10_000;
    const { context } = createFakeAudioContext('running');
    const controller = new LobbyChimeController({
      createAudioContext: () => context,
      now: () => nowMs,
    });
    await controller.unlock();

    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_CALLED',
        isReset: false,
        lastEventId: 'evt-1',
      })
    ).toBe('called');

    // Reset clears ledger and never chimes
    nowMs += 5_000;
    expect(
      controller.handleStreamEvent({
        eventName: 'INITIAL_DISPLAY',
        isReset: true,
        lastEventId: 'evt-reset',
      })
    ).toBeNull();

    // Same id can chime again after reset cleared the ledger
    nowMs += 5_000;
    expect(
      controller.handleStreamEvent({
        eventName: 'TICKET_CALLED',
        isReset: false,
        lastEventId: 'evt-1',
      })
    ).toBe('called');

    controller.mute();
    expect(controller.isUnlocked()).toBe(false);
    controller.destroy();
  });
});
