import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import type { LobbyDisplay } from '@/lib/sse/lobby';
import { createMockEventSourceHarness } from '@test-support/mock-event-source';

import { LOBBY_CALL_HIGHLIGHT_MS, LOBBY_PAGE_ROTATION_MS } from './lobby-board-logic';
import { type WebAudioContextLike } from './lobby-chime';
import { LobbyDisplayBoard } from './lobby-display-board';

function makeDisplay(callingCount: number, servingCount: number): LobbyDisplay {
  return {
    tenantCode: 'clinic-sai-gon',
    workDate: '2026-12-17',
    generatedAt: '2026-12-17T08:00:00',
    callingTickets: Array.from({ length: callingCount }).map((...args) => {
      const idx = args[1];
      return {
        ticketCode: `A-00${idx + 1}`,
        serviceName: 'Khám tổng quát',
        counterLabel: `Phòng 20${idx + 1}`,
        status: 'CALLING' as const,
        recallCount: 0,
        calledAt: `2026-12-17T08:0${idx}:00`,
        servedAt: null,
      };
    }),
    servingTickets: Array.from({ length: servingCount }).map((...args) => {
      const idx = args[1];
      return {
        ticketCode: `B-00${idx + 1}`,
        serviceName: 'Xét nghiệm',
        counterLabel: `Quầy 0${idx + 1}`,
        status: 'SERVING' as const,
        recallCount: 0,
        calledAt: `2026-12-17T07:5${idx}:00`,
        servedAt: `2026-12-17T07:5${idx}:30`,
      };
    }),
  };
}

describe('LobbyDisplayBoard', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders symmetric 50-50 columns, shrinks rows when <4 cards, and omits manual refresh', () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LobbyDisplayBoard
        tenantCode="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialDisplay={makeDisplay(2, 1)}
        eventSourceFactory={mockSse.factory}
      />
    );

    expect(screen.getByText('Phòng khám Sài Gòn')).toBeInTheDocument();
    expect(screen.getByText('Đang gọi số')).toBeInTheDocument();
    expect(screen.getByText('Đang phục vụ')).toBeInTheDocument();
    const board = document.querySelector('[data-lobby-board="true"]');
    const main = document.querySelector('main');
    const footer = document.querySelector('footer');
    expect(board?.tagName).toBe('DIV');
    expect(main).not.toBeNull();
    expect(footer).not.toBeNull();
    expect(footer?.closest('main')).toBeNull();
    expect(main?.parentElement).toBe(board);
    expect(footer?.parentElement).toBe(board);

    const headings = Array.from(document.querySelectorAll('main h1, main h2')).map(
      (node) => node.tagName
    );
    expect(headings).toEqual(['H1', 'H2', 'H2']);
    expect(screen.getByText('A-002')).toBeInTheDocument();
    expect(screen.getByText('A-001')).toBeInTheDocument();
    expect(screen.getByText('B-001')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();

    const callingGrid = document.querySelector('[data-column-grid="calling"]');
    expect(callingGrid?.getAttribute('data-visible-rows')).toBe('2');
  });

  it('keeps the non-blocking audio prompt bar visible past 12 seconds until dismissed and preserves aria-pressed on footer toggle', async () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const promptBar = screen.getByRole('region', { name: 'Thông báo bật âm thanh' });
    expect(promptBar).toBeInTheDocument();
    expect(
      screen.getByText(
        'Âm thanh thông báo đang tắt. Nhấn Bật âm thanh để phát chuông khi gọi số mới.'
      )
    ).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(17_000);
    });

    // Prompt bar must remain visible until explicitly dismissed or unlocked (WCAG 2.2 SC 2.2.1).
    expect(screen.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeInTheDocument();

    const hidePromptButton = screen.getByRole('button', { name: 'Ẩn thông báo' });
    const enableAudioButton = screen.getByRole('button', { name: 'Bật âm thanh' });
    for (const barButton of [hidePromptButton, enableAudioButton]) {
      expect(barButton.className).toContain('focus-visible:outline-2');
      expect(barButton.className).toContain('focus-visible:outline-offset-2');
      expect(barButton.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
      expect(barButton.className).not.toContain('focus-visible:ring-');
    }

    fireEvent.click(hidePromptButton);
    expect(
      screen.queryByRole('region', { name: 'Thông báo bật âm thanh' })
    ).not.toBeInTheDocument();

    const audioToggle = screen.getByRole('button', { name: 'Âm thanh: Tắt' });
    const rotationToggle = screen.getByRole('button', { name: 'Tạm dừng chuyển trang' });
    expect(audioToggle).toHaveAttribute('aria-pressed', 'false');
    for (const footerButton of [audioToggle, rotationToggle]) {
      expect(footerButton.className).toContain('focus-visible:outline-2');
      expect(footerButton.className).toContain('focus-visible:outline-offset-2');
      expect(footerButton.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
      expect(footerButton.className).not.toContain('focus-visible:ring-');
    }
  });

  it('unlocks chimes from the prompt bar, hides the bar, updates footer aria-pressed, and announces politely', async () => {
    const mockSse = createMockEventSourceHarness();
    let audioState: string = 'suspended';
    const resume = jest.fn(async () => {
      audioState = 'running';
    });
    const fakeContext: WebAudioContextLike = {
      get state() {
        return audioState;
      },
      currentTime: 0,
      destination: {},
      resume,
      createOscillator: jest.fn(),
      createGain: jest.fn(),
    };

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
          createAudioContext={() => fakeContext}
        />
      </LiveAnnouncerProvider>
    );

    expect(screen.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Âm thanh: Tắt' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Bật âm thanh' }));
    });

    expect(resume).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('region', { name: 'Thông báo bật âm thanh' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Âm thanh: Bật' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Đã bật âm thanh thông báo.'
    );
  });

  it('keeps the prompt bar visible and announces failure when audio unlock is unavailable', async () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
          createAudioContext={() => null}
        />
      </LiveAnnouncerProvider>
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Bật âm thanh' }));
    });

    expect(screen.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Âm thanh: Tắt' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Chưa thể bật âm thanh thông báo.'
    );
  });

  it('pauses and resumes 8-second auto-rotation via keyboard-accessible control and announces called tickets politely', async () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(5, 1)}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));

    const pauseButton = screen.getByRole('button', { name: 'Tạm dừng chuyển trang' });
    expect(pauseButton).toHaveAttribute('aria-pressed', 'false');
    const pager = document.querySelector('[data-column-pager="calling"]');
    expect(pager).not.toBeNull();
    expect(pager).not.toHaveAttribute('aria-label');
    expect(pager?.querySelector('.sr-only')).toHaveTextContent('Trang 1 trên 2');
    const visualFraction = screen.getByText('1/2');
    expect(visualFraction).toBeInTheDocument();
    expect(visualFraction).toHaveAttribute('aria-hidden', 'true');

    // Pause rotation -> advancing 8s must NOT flip pages
    fireEvent.click(pauseButton);
    expect(screen.getByRole('button', { name: 'Tiếp tục chuyển trang' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    act(() => {
      jest.advanceTimersByTime(LOBBY_PAGE_ROTATION_MS * 2);
    });
    expect(screen.getByText('1/2')).toBeInTheDocument();

    // Resume rotation -> advancing 8s flips to page 2/2
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục chuyển trang' }));
    act(() => {
      jest.advanceTimersByTime(LOBBY_PAGE_ROTATION_MS);
    });
    expect(screen.getByText('2/2')).toBeInTheDocument();

    // Incoming TICKET_CALLED announces politely via persistent LiveAnnouncer
    const source = mockSse.sources[mockSse.sources.length - 1];
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({ display: makeDisplay(6, 1) }),
        'boot-1:99'
      );
    });

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveTextContent(/Mời số A-006 tới Phòng 206/i);
  });

  it('pages >4 cards every 8s and jumps to page 1 with 3s highlight on TICKET_CALLED', async () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LobbyDisplayBoard
        tenantCode="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialDisplay={makeDisplay(5, 1)}
        eventSourceFactory={mockSse.factory}
      />
    );

    // Dismiss audio prompt bar
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));

    expect(screen.getByText('1/2')).toBeInTheDocument();
    // Advance 8s -> moves to page 2/2
    act(() => {
      jest.advanceTimersByTime(LOBBY_PAGE_ROTATION_MS);
    });
    expect(screen.getByText('2/2')).toBeInTheDocument();

    // Incoming TICKET_CALLED jumps calling column back to page 1/2 with Mới gọi highlight
    const source = mockSse.sources[mockSse.sources.length - 1];
    expect(source).toBeDefined();
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({
          display: makeDisplay(6, 1),
        }),
        'boot-1:10'
      );
    });

    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText('Mới gọi')).toBeInTheDocument();

    // Highlight clears after 3 seconds
    act(() => {
      jest.advanceTimersByTime(LOBBY_CALL_HIGHLIGHT_MS + 50);
    });
    expect(screen.queryByText('Mới gọi')).not.toBeInTheDocument();
  });

  it('clears both call highlights cleanly when two calls arrive 1 second apart', async () => {
    const mockSse = createMockEventSourceHarness();
    render(
      <LobbyDisplayBoard
        tenantCode="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialDisplay={makeDisplay(1, 1)}
        eventSourceFactory={mockSse.factory}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));
    const source = mockSse.sources[mockSse.sources.length - 1];
    expect(source).toBeDefined();

    // Call 1 at t=0s (newest is A-002)
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({ display: makeDisplay(2, 1) }),
        'boot-1:20'
      );
    });
    const highlightedCard = document.querySelector('[data-ticket-code="A-002"]');
    expect(highlightedCard?.getAttribute('data-highlight')).toBe('called');
    expect(highlightedCard?.className).toContain('after:animate-nt-calling-pulse');
    expect(highlightedCard?.className).toContain('motion-reduce:after:animate-none');
    expect(highlightedCard?.className).not.toContain('animate-pulse');

    // Call 2 at t=1s (newest is A-003)
    await act(async () => {
      jest.advanceTimersByTime(1_000);
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({ display: makeDisplay(3, 1) }),
        'boot-1:21'
      );
    });
    expect(
      document.querySelector('[data-ticket-code="A-002"]')?.getAttribute('data-highlight')
    ).toBe('called');
    expect(
      document.querySelector('[data-ticket-code="A-003"]')?.getAttribute('data-highlight')
    ).toBe('called');

    // At t=3.1s (2.1s after Call 2): A-002 has expired while A-003 stays highlighted
    act(() => {
      jest.advanceTimersByTime(2_100);
    });
    expect(
      document.querySelector('[data-ticket-code="A-002"]')?.getAttribute('data-highlight')
    ).toBeNull();
    expect(
      document.querySelector('[data-ticket-code="A-003"]')?.getAttribute('data-highlight')
    ).toBe('called');

    // At t=4.2s (3.2s after Call 2): both highlights are cleared
    act(() => {
      jest.advanceTimersByTime(1_100);
    });
    expect(screen.queryByText('Mới gọi')).not.toBeInTheDocument();
  });

  it('does not trap keyboard focus in the audio prompt bar and allows keyboard dismissal', async () => {
    jest.useRealTimers();
    const user = userEvent.setup();
    const mockSse = createMockEventSourceHarness();
    render(
      <LobbyDisplayBoard
        tenantCode="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialDisplay={makeDisplay(1, 1)}
        eventSourceFactory={mockSse.factory}
      />
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const promptBar = screen.getByRole('region', { name: 'Thông báo bật âm thanh' });
    const hideButton = screen.getByRole('button', { name: 'Ẩn thông báo' });
    const enableButton = screen.getByRole('button', { name: 'Bật âm thanh' });
    const pauseButton = screen.getByRole('button', { name: 'Tạm dừng chuyển trang' });

    await user.tab();
    expect(document.activeElement).toBe(hideButton);
    await user.tab();
    expect(document.activeElement).toBe(enableButton);
    await user.tab();
    expect(document.activeElement).toBe(pauseButton);
    expect(promptBar.contains(document.activeElement)).toBe(false);

    hideButton.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Thông báo bật âm thanh' })
      ).not.toBeInTheDocument();
    });
  });

  it('highlights and announces only the recalled ticket on page 1 in a multi-counter queue', async () => {
    const mockSse = createMockEventSourceHarness();
    const display = makeDisplay(2, 0);
    // Counter 1 called A-001 earlier, Counter 2 called A-002 later (so callingTickets[0] is A-002).
    const recalledTicket = {
      ...display.callingTickets[0],
      counterLabel: 'Quầy 1',
      recallCount: 1,
    };
    const updatedDisplay: LobbyDisplay = {
      ...display,
      callingTickets: [
        recalledTicket,
        {
          ...display.callingTickets[1],
          counterLabel: 'Quầy 2',
        },
      ],
    };

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={updatedDisplay}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));
    act(() => {
      jest.advanceTimersByTime(300);
    });
    const source = mockSse.sources[mockSse.sources.length - 1];

    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: recalledTicket,
          display: updatedDisplay,
        }),
        'boot-1:30'
      );
    });

    expect(
      document.querySelector('[data-ticket-code="A-001"]')?.getAttribute('data-highlight')
    ).toBe('recalled');
    expect(
      document.querySelector('[data-ticket-code="A-002"]')?.getAttribute('data-highlight')
    ).toBeNull();
    expect(screen.getByText('Gọi lại')).toBeInTheDocument();

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveTextContent(/Gọi lại số A-001, mời tới Quầy 1\./i);
  });

  it('jumps to page 2, resets the rotation timer, and highlights a recalled ticket on page 2', async () => {
    const mockSse = createMockEventSourceHarness();
    // 5 calling tickets: sorted descending by calledAt -> page 1 has A-005..A-002, page 2 has A-001.
    const display = makeDisplay(5, 1);
    const recalledTicket = {
      ...display.callingTickets[0], // A-001 (oldest calledAt -> index 4 -> page 2)
      recallCount: 1,
    };
    const updatedDisplay: LobbyDisplay = {
      ...display,
      callingTickets: [recalledTicket, ...display.callingTickets.slice(1)],
    };

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={display}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));
    expect(screen.getByText('1/2')).toBeInTheDocument();

    // Advance 6s into the 8s rotation interval before the recall arrives.
    act(() => {
      jest.advanceTimersByTime(6_000);
    });
    expect(screen.getByText('1/2')).toBeInTheDocument();

    const source = mockSse.sources[mockSse.sources.length - 1];
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: recalledTicket,
          display: updatedDisplay,
        }),
        'boot-1:40'
      );
    });

    // Immediately switches to page 2/2 and highlights A-001.
    expect(screen.getByText('2/2')).toBeInTheDocument();
    expect(
      document.querySelector('[data-ticket-code="A-001"]')?.getAttribute('data-highlight')
    ).toBe('recalled');
    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveTextContent(/Gọi lại số A-001, mời tới Phòng 201\./i);

    // Rotation timer was reset: advancing 4s (past the original 8s mark) must keep page 2/2 visible.
    act(() => {
      jest.advanceTimersByTime(4_000);
    });
    expect(screen.getByText('2/2')).toBeInTheDocument();

    // Advancing another 4s (8s total since recall) rotates back to page 1/2.
    act(() => {
      jest.advanceTimersByTime(4_000);
    });
    expect(screen.getByText('1/2')).toBeInTheDocument();
  });

  it('triggers separate highlights, chimes, and announcements for consecutive recalls even when callingTickets[0] is unchanged', async () => {
    const mockSse = createMockEventSourceHarness();
    const oscillatorStarts: number[] = [];
    const mockAudioContext = () => ({
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: jest.fn().mockResolvedValue(undefined),
      createOscillator: () => ({
        type: 'sine' as OscillatorType,
        frequency: { setValueAtTime: jest.fn() },
        connect: jest.fn(),
        start: (when = 0) => {
          oscillatorStarts.push(when);
        },
        stop: jest.fn(),
      }),
      createGain: () => ({
        gain: {
          setValueAtTime: jest.fn(),
          exponentialRampToValueAtTime: jest.fn(),
        },
        connect: jest.fn(),
      }),
      close: jest.fn().mockResolvedValue(undefined),
    });

    // 3 calling tickets: callingTickets[0] after sorting is A-003 (unchanged across both recalls).
    const display = makeDisplay(3, 0);
    const ticketA001 = { ...display.callingTickets[0], recallCount: 1 };
    const ticketA002 = { ...display.callingTickets[1], recallCount: 1 };

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={display}
          eventSourceFactory={mockSse.factory}
          createAudioContext={mockAudioContext}
        />
      </LiveAnnouncerProvider>
    );

    // Enable audio so chimes play, then clear LiveAnnouncer's 250ms polite queue cooldown.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Bật âm thanh' }));
    });
    act(() => {
      jest.advanceTimersByTime(300);
    });

    const source = mockSse.sources[mockSse.sources.length - 1];

    // Recall 1: A-001
    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: ticketA001,
          display,
        }),
        'boot-1:50'
      );
    });

    expect(
      document.querySelector('[data-ticket-code="A-001"]')?.getAttribute('data-highlight')
    ).toBe('recalled');
    expect(
      document.querySelector('[data-ticket-code="A-003"]')?.getAttribute('data-highlight')
    ).toBeNull();
    const firstChimeNotes = oscillatorStarts.length;
    expect(firstChimeNotes).toBeGreaterThan(0);

    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    expect(politeRegion).toHaveTextContent(/Gọi lại số A-001, mời tới Phòng 201\./i);

    // Advance past 1.5s chime coalesce window, then Recall 2: A-002 (callingTickets[0] is still A-003).
    await act(async () => {
      jest.advanceTimersByTime(1_600);
      source?.emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: ticketA002,
          display,
        }),
        'boot-1:51'
      );
    });

    expect(
      document.querySelector('[data-ticket-code="A-002"]')?.getAttribute('data-highlight')
    ).toBe('recalled');
    expect(oscillatorStarts.length).toBeGreaterThan(firstChimeNotes);
    expect(politeRegion).toHaveTextContent(/Gọi lại số A-002, mời tới Phòng 202\./i);
  });

  it('clears stale highlights safely on reset frames without a ticket payload', async () => {
    const mockSse = createMockEventSourceHarness();
    const display = makeDisplay(2, 0);
    const ticketA001 = display.callingTickets[0];

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={display}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));
    const source = mockSse.sources[mockSse.sources.length - 1];

    await act(async () => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_RECALLED',
        JSON.stringify({
          eventType: 'TICKET_RECALLED',
          ticket: ticketA001,
          display,
        }),
        'boot-1:60'
      );
    });
    expect(
      document.querySelector('[data-ticket-code="A-001"]')?.getAttribute('data-highlight')
    ).toBe('recalled');

    // Reconnect reset frame without payload.ticket clears stale highlights.
    await act(async () => {
      source?.emitEvent(
        'INITIAL_DISPLAY',
        JSON.stringify({
          eventType: 'INITIAL_DISPLAY',
          reason: 'REPLAY_GAP',
          display,
        }),
        'boot-2:1'
      );
    });

    expect(
      document.querySelector('[data-ticket-code="A-001"]')?.getAttribute('data-highlight')
    ).toBeNull();
    expect(screen.queryByText('Gọi lại')).not.toBeInTheDocument();
  });

  it('transfers focus to the footer audio toggle and announces politely when dismissing the audio prompt bar', async () => {
    jest.useRealTimers();
    const user = userEvent.setup();
    const mockSse = createMockEventSourceHarness();

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
        />
      </LiveAnnouncerProvider>
    );

    const hideButton = screen.getByRole('button', { name: 'Ẩn thông báo' });
    const footerAudioToggle = screen.getByRole('button', { name: 'Âm thanh: Tắt' });

    hideButton.focus();
    expect(document.activeElement).toBe(hideButton);

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Thông báo bật âm thanh' })
      ).not.toBeInTheDocument();
      expect(document.activeElement).toBe(footerAudioToggle);
    });
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Đã ẩn thông báo bật âm thanh.'
    );
  });

  it('transfers focus to the footer audio toggle when unlocking audio from the prompt bar', async () => {
    jest.useRealTimers();
    const user = userEvent.setup();
    const mockSse = createMockEventSourceHarness();
    let audioState: string = 'suspended';
    const fakeContext: WebAudioContextLike = {
      get state() {
        return audioState;
      },
      currentTime: 0,
      destination: {},
      resume: jest.fn(async () => {
        audioState = 'running';
      }),
      createOscillator: jest.fn(),
      createGain: jest.fn(),
    };

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
          createAudioContext={() => fakeContext}
        />
      </LiveAnnouncerProvider>
    );

    const enableButton = screen.getByRole('button', { name: 'Bật âm thanh' });
    enableButton.focus();
    expect(document.activeElement).toBe(enableButton);

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Thông báo bật âm thanh' })
      ).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Âm thanh: Bật' }));
    });
    expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
      'Đã bật âm thanh thông báo.'
    );
  });

  it('keeps focus on the prompt button when audio unlock fails', async () => {
    jest.useRealTimers();
    const user = userEvent.setup();
    const mockSse = createMockEventSourceHarness();

    render(
      <LiveAnnouncerProvider>
        <LobbyDisplayBoard
          tenantCode="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialDisplay={makeDisplay(1, 1)}
          eventSourceFactory={mockSse.factory}
          createAudioContext={() => null}
        />
      </LiveAnnouncerProvider>
    );

    const enableButton = screen.getByRole('button', { name: 'Bật âm thanh' });
    enableButton.focus();
    expect(document.activeElement).toBe(enableButton);

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(document.querySelector('[data-live-announcer="polite"]')).toHaveTextContent(
        'Chưa thể bật âm thanh thông báo.'
      );
    });
    // Wait a couple of frames to verify focus does not move away to the footer toggle.
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    });

    expect(screen.getByRole('region', { name: 'Thông báo bật âm thanh' })).toBeInTheDocument();
    expect(document.activeElement).toBe(enableButton);
  });

  it('cancels pending focus handoff animation frame on unmount', () => {
    const mockSse = createMockEventSourceHarness();
    const rafSpy = jest.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cafSpy = jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

    try {
      const { unmount } = render(
        <LiveAnnouncerProvider>
          <LobbyDisplayBoard
            tenantCode="clinic-sai-gon"
            tenantName="Phòng khám Sài Gòn"
            initialDisplay={makeDisplay(1, 1)}
            eventSourceFactory={mockSse.factory}
          />
        </LiveAnnouncerProvider>
      );

      fireEvent.click(screen.getByRole('button', { name: 'Ẩn thông báo' }));
      expect(rafSpy).toHaveBeenCalledTimes(1);

      unmount();
      expect(cafSpy).toHaveBeenCalledWith(42);
    } finally {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    }
  });
});
