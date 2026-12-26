import {
  LOBBY_LOST_RETRY_DELAY_MS,
  LOBBY_RECOVERY_DELAYS_MS,
  LOBBY_STREAM_EVENT_NAMES,
  applyLobbyStreamUpdate,
  buildLobbyStreamUrl,
  createLobbyRecoveryPolicy,
  readLobbyAnnouncementFromPayload,
  readLobbyDisplay,
  readLobbyDisplayFromPayload,
  readLobbyTicketFromPayload,
} from './lobby';

function recoveryContext(closedCount: number) {
  return { closedCount, cursor: null, url: '/stream' };
}

describe('buildLobbyStreamUrl', () => {
  it('builds the same-origin public Lobby stream URL', () => {
    expect(buildLobbyStreamUrl('shop-b')).toBe(
      '/api/v1/public/queue/display/stream?tenantCode=shop-b'
    );
  });

  it('encodes the tenant code as a single query parameter', () => {
    const url = new URL(buildLobbyStreamUrl('cơ sở & co'), 'http://localhost');

    expect(url.pathname).toBe('/api/v1/public/queue/display/stream');
    expect(url.searchParams.get('tenantCode')).toBe('cơ sở & co');
  });

  it('never resolves to another origin', () => {
    expect(buildLobbyStreamUrl('shop-b').startsWith('/api/v1/')).toBe(true);
  });
});

describe('createLobbyRecoveryPolicy', () => {
  it('recreates the source after 1 s, 2 s, and 4 s', () => {
    const policy = createLobbyRecoveryPolicy();

    expect(LOBBY_RECOVERY_DELAYS_MS).toEqual([1_000, 2_000, 4_000]);
    expect(policy.onClosed(recoveryContext(1))).toEqual({
      action: 'reconnect',
      delayMs: 1_000,
    });
    expect(policy.onClosed(recoveryContext(2))).toEqual({
      action: 'reconnect',
      delayMs: 2_000,
    });
    expect(policy.onClosed(recoveryContext(3))).toEqual({
      action: 'reconnect',
      delayMs: 4_000,
    });
  });

  it('settles to lost and retries every 60 s indefinitely', () => {
    const policy = createLobbyRecoveryPolicy();

    expect(LOBBY_LOST_RETRY_DELAY_MS).toBe(60_000);
    for (const closedCount of [4, 5, 12]) {
      expect(policy.onClosed(recoveryContext(closedCount))).toEqual({
        action: 'lost',
        retryDelayMs: 60_000,
      });
    }
  });
});

describe('LOBBY_STREAM_EVENT_NAMES', () => {
  it('subscribes to snapshots, every lobby delta, and the fallback frame name', () => {
    expect(LOBBY_STREAM_EVENT_NAMES).toEqual([
      'INITIAL_DISPLAY',
      'TICKET_CALLED',
      'TICKET_RECALLED',
      'TICKET_SERVING',
      'TICKET_COMPLETED',
      'TICKET_AUTO_COMPLETED',
      'TICKET_NO_SHOW',
      'lobby-update',
    ]);
  });
});

describe('readLobbyDisplay', () => {
  it('projects the allowlisted display fields and drops customer identity', () => {
    const display = readLobbyDisplay({
      tenantCode: 'shop-b',
      workDate: '2026-12-11',
      generatedAt: '2026-12-11T08:00:00',
      callingTickets: [
        {
          id: 'ticket-1',
          ticketCode: 'A001',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Quầy 02',
          status: 'CALLING',
          recallCount: 1,
          calledAt: '2026-12-11T07:59:00',
          customerName: 'Nguyễn Văn A',
          customerPhone: '0901234567',
          providerName: 'Bác sĩ Lan',
        },
      ],
      servingTickets: [
        {
          ticketCode: 'A002',
          serviceName: 'Tiêm chủng',
          counterLabel: null,
          status: 'SERVING',
          servedAt: '2026-12-11T07:50:00',
        },
      ],
    });

    expect(display).toEqual({
      tenantCode: 'shop-b',
      workDate: '2026-12-11',
      generatedAt: '2026-12-11T08:00:00',
      callingTickets: [
        {
          ticketCode: 'A001',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Quầy 02',
          status: 'CALLING',
          recallCount: 1,
          calledAt: '2026-12-11T07:59:00',
          servedAt: null,
        },
      ],
      servingTickets: [
        {
          ticketCode: 'A002',
          serviceName: 'Tiêm chủng',
          counterLabel: null,
          status: 'SERVING',
          recallCount: null,
          calledAt: null,
          servedAt: '2026-12-11T07:50:00',
        },
      ],
    });
    expect(JSON.stringify(display)).not.toContain('Nguyễn');
    expect(JSON.stringify(display)).not.toContain('0901234567');
    expect(JSON.stringify(display)).not.toContain('Bác sĩ Lan');
  });

  it('returns an empty board when the ticket lists are missing', () => {
    expect(readLobbyDisplay({ tenantCode: 'shop-b' })).toEqual({
      tenantCode: 'shop-b',
      workDate: null,
      generatedAt: null,
      callingTickets: [],
      servingTickets: [],
    });
  });

  it('drops rows without the two required identity fields', () => {
    const display = readLobbyDisplay({
      callingTickets: [
        { ticketCode: 'A001', serviceName: 'Khám tổng quát' },
        { ticketCode: '', serviceName: 'Thiếu mã' },
        { ticketCode: 'A003' },
        'not-a-row',
      ],
      servingTickets: [],
    });

    expect(display?.callingTickets).toHaveLength(1);
    expect(display?.callingTickets[0].ticketCode).toBe('A001');
  });

  it('returns null for non-object payloads', () => {
    expect(readLobbyDisplay(null)).toBeNull();
    expect(readLobbyDisplay('display')).toBeNull();
    expect(readLobbyDisplay([])).toBeNull();
  });

  it('keeps only known Queue Ticket statuses on a card', () => {
    const display = readLobbyDisplay({
      callingTickets: [
        { ticketCode: 'A001', serviceName: 'Khám tổng quát', status: 'CALLING' },
        { ticketCode: 'A002', serviceName: 'Khám tổng quát', status: 'HOLD' },
      ],
      servingTickets: [{ ticketCode: 'A003', serviceName: 'Khám tổng quát', status: 'SERVING' }],
    });

    expect(display?.callingTickets.map((ticket) => ticket.status)).toEqual(['CALLING', null]);
    expect(display?.servingTickets[0]?.status).toBe('SERVING');
  });

  it('coerces non-finite numbers, wrong-typed optional fields, and non-array lists safely', () => {
    const display = readLobbyDisplay({
      tenantCode: 123,
      workDate: false,
      generatedAt: {},
      callingTickets: [
        {
          ticketCode: 'A001',
          serviceName: 'Khám tổng quát',
          counterLabel: 42,
          status: 99,
          recallCount: Number.NaN,
          calledAt: true,
          servedAt: [],
        },
        {
          ticketCode: 'A002',
          serviceName: 'Tiêm chủng',
          recallCount: Number.POSITIVE_INFINITY,
        },
      ],
      servingTickets: 'not-an-array',
    });

    expect(display).toEqual({
      tenantCode: null,
      workDate: null,
      generatedAt: null,
      callingTickets: [
        {
          ticketCode: 'A001',
          serviceName: 'Khám tổng quát',
          counterLabel: null,
          status: null,
          recallCount: null,
          calledAt: null,
          servedAt: null,
        },
        {
          ticketCode: 'A002',
          serviceName: 'Tiêm chủng',
          counterLabel: null,
          status: null,
          recallCount: null,
          calledAt: null,
          servedAt: null,
        },
      ],
      servingTickets: [],
    });
  });
});

describe('readLobbyDisplayFromPayload', () => {
  it('reads the display carried by a Lobby event payload', () => {
    const display = readLobbyDisplayFromPayload({
      eventType: 'INITIAL_DISPLAY',
      display: {
        callingTickets: [{ ticketCode: 'A001', serviceName: 'Khám tổng quát' }],
        servingTickets: [],
      },
    });

    expect(display?.callingTickets[0]?.ticketCode).toBe('A001');
  });

  it('returns null when the payload has no display', () => {
    expect(readLobbyDisplayFromPayload(null)).toBeNull();
    expect(readLobbyDisplayFromPayload({ eventType: 'TICKET_CALLED' })).toBeNull();
  });
});

describe('readLobbyTicketFromPayload', () => {
  it('projects payload.ticket through the LobbyTicket allowlist and strips PII and unknown fields', () => {
    const ticket = readLobbyTicketFromPayload({
      eventType: 'TICKET_RECALLED',
      ticket: {
        id: 'db-uuid-123',
        ticketCode: 'A-001',
        serviceName: 'Khám tổng quát',
        counterLabel: 'Quầy 01',
        status: 'CALLING',
        recallCount: 2,
        calledAt: '2026-12-11T07:59:00',
        servedAt: null,
        customerName: 'Nguyễn Văn A',
        customerPhone: '0901234567',
        staffName: 'Nhân viên B',
        version: 4,
      },
    });

    expect(ticket).toEqual({
      ticketCode: 'A-001',
      serviceName: 'Khám tổng quát',
      counterLabel: 'Quầy 01',
      status: 'CALLING',
      recallCount: 2,
      calledAt: '2026-12-11T07:59:00',
      servedAt: null,
    });
    expect(JSON.stringify(ticket)).not.toContain('Nguyễn');
    expect(JSON.stringify(ticket)).not.toContain('0901234567');
    expect(JSON.stringify(ticket)).not.toContain('Nhân viên B');
    expect(JSON.stringify(ticket)).not.toContain('db-uuid-123');
  });

  it('returns null when payload or payload.ticket is missing or invalid', () => {
    expect(readLobbyTicketFromPayload(null)).toBeNull();
    expect(readLobbyTicketFromPayload({ eventType: 'INITIAL_DISPLAY' })).toBeNull();
    expect(readLobbyTicketFromPayload({ ticket: { ticketCode: 'A-001' } })).toBeNull();
    expect(readLobbyTicketFromPayload({ ticket: 'not-a-ticket' })).toBeNull();
  });
});

describe('readLobbyAnnouncementFromPayload', () => {
  it('reads announcementMessage when present as a string', () => {
    expect(
      readLobbyAnnouncementFromPayload({
        eventType: 'TICKET_RECALLED',
        announcementMessage: 'Gọi lại số A-001, mời tới Quầy 01.',
      })
    ).toBe('Gọi lại số A-001, mời tới Quầy 01.');
  });

  it('returns null when announcementMessage is missing or not a string', () => {
    expect(readLobbyAnnouncementFromPayload(null)).toBeNull();
    expect(readLobbyAnnouncementFromPayload({ eventType: 'INITIAL_DISPLAY' })).toBeNull();
    expect(readLobbyAnnouncementFromPayload({ announcementMessage: 42 })).toBeNull();
  });
});

describe('applyLobbyStreamUpdate', () => {
  const previous = readLobbyDisplay({
    tenantCode: 'shop-b',
    callingTickets: [{ ticketCode: 'A001', serviceName: 'Khám tổng quát' }],
    servingTickets: [],
  });

  it('replaces the board wholesale for a reset snapshot', () => {
    const next = applyLobbyStreamUpdate(previous, {
      isReset: true,
      payload: {
        eventType: 'INITIAL_DISPLAY',
        reason: 'REPLAY_GAP',
        display: {
          callingTickets: [{ ticketCode: 'B002', serviceName: 'Tiêm chủng' }],
          servingTickets: [],
        },
      },
    });

    expect(next?.callingTickets.map((ticket) => ticket.ticketCode)).toEqual(['B002']);
    expect(next?.callingTickets).not.toBe(previous?.callingTickets);
  });

  it('replaces the board wholesale on a delta frame that carries a full display', () => {
    const next = applyLobbyStreamUpdate(previous, {
      isReset: false,
      payload: {
        eventType: 'TICKET_CALLED',
        display: {
          callingTickets: [
            { ticketCode: 'C003', serviceName: 'Khám tổng quát' },
            { ticketCode: 'C004', serviceName: 'Khám tổng quát' },
          ],
          servingTickets: [],
        },
      },
    });

    expect(next?.callingTickets.map((ticket) => ticket.ticketCode)).toEqual(['C003', 'C004']);
  });

  it('keeps the previous board for a delta frame without a display', () => {
    const next = applyLobbyStreamUpdate(previous, {
      isReset: false,
      payload: { eventType: 'TICKET_CALLED' },
    });

    expect(next).toBe(previous);
  });

  it('clears the board for a reset frame without a display', () => {
    const next = applyLobbyStreamUpdate(previous, {
      isReset: true,
      payload: { reason: 'SERVER_RESTART' },
    });

    expect(next).toBeNull();
  });
});
