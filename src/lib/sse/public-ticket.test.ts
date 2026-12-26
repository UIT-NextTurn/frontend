import {
  PUBLIC_TICKET_SNAPSHOT_PATH,
  PUBLIC_TICKET_STREAM_EVENT_NAMES,
  PUBLIC_TICKET_STREAM_PATH,
  applyPublicTicketStreamUpdate,
  buildPublicTicketSnapshotUrl,
  buildPublicTicketStreamUrl,
  createPublicTicketRecoveryPolicy,
  fetchPublicTicketSnapshot,
  isPublicTicketStatus,
  isTerminalTicketStatus,
  readPublicTicketSnapshot,
  readPublicTicketSnapshotFromRestPayload,
  withPublicTicketCursor,
  type PublicTicketSnapshot,
} from './public-ticket';

const TENANT_CODE = 'shop-b';
const TICKET_CODE = 'A-001';
const STREAM_URL = `${PUBLIC_TICKET_STREAM_PATH}/${TICKET_CODE}/stream?tenantCode=${TENANT_CODE}`;

function requireSnapshot(value: unknown): PublicTicketSnapshot {
  const snapshot = readPublicTicketSnapshot(value);
  if (!snapshot) {
    throw new Error('Expected a valid Public Queue Ticket snapshot.');
  }
  return snapshot;
}

function snapshotWithStatus(status: string): PublicTicketSnapshot {
  return requireSnapshot({ ticketCode: TICKET_CODE, status });
}

function recoveryContext(closedCount = 1, cursor: string | null = null) {
  return { closedCount, cursor, url: STREAM_URL };
}

describe('buildPublicTicketStreamUrl', () => {
  it('builds the same-origin Public Queue Ticket stream URL', () => {
    expect(buildPublicTicketStreamUrl({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })).toBe(
      STREAM_URL
    );
    expect(PUBLIC_TICKET_STREAM_PATH).toBe('/api/v1/public/tickets');
  });

  it('encodes the ticket code as one path segment and the tenant as one query value', () => {
    const url = new URL(
      buildPublicTicketStreamUrl({ tenantCode: 'cơ sở & co', ticketCode: 'A 001/2' }),
      'http://localhost'
    );

    expect(url.pathname).toBe('/api/v1/public/tickets/A%20001%2F2/stream');
    expect(url.searchParams.get('tenantCode')).toBe('cơ sở & co');
  });

  it('appends a lastEventId cursor only when one exists', () => {
    const context = { tenantCode: TENANT_CODE, ticketCode: TICKET_CODE };

    expect(buildPublicTicketStreamUrl(context, 'boot.7')).toBe(`${STREAM_URL}&lastEventId=boot.7`);
    expect(buildPublicTicketStreamUrl(context, '')).toBe(STREAM_URL);
    expect(buildPublicTicketStreamUrl(context, null)).toBe(STREAM_URL);
  });
});

describe('buildPublicTicketSnapshotUrl', () => {
  it('builds the same-origin BFF snapshot URL used for one recovery fetch', () => {
    expect(PUBLIC_TICKET_SNAPSHOT_PATH).toBe('/api/public/tickets');
    expect(buildPublicTicketSnapshotUrl({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })).toBe(
      `/api/public/tickets/${TICKET_CODE}?tenantCode=${TENANT_CODE}`
    );
  });

  it('keeps the stream on the browser-native backend path', () => {
    expect(PUBLIC_TICKET_STREAM_PATH).toBe('/api/v1/public/tickets');
  });
});

describe('withPublicTicketCursor', () => {
  it('appends the cursor to the existing query string', () => {
    expect(withPublicTicketCursor(STREAM_URL, 'boot.7')).toBe(`${STREAM_URL}&lastEventId=boot.7`);
  });

  it('returns the cold-start URL unchanged when the cursor is empty', () => {
    expect(withPublicTicketCursor(STREAM_URL, null)).toBe(STREAM_URL);
    expect(withPublicTicketCursor(STREAM_URL, '')).toBe(STREAM_URL);
  });
});

describe('PUBLIC_TICKET_STREAM_EVENT_NAMES', () => {
  it('subscribes to snapshots, every ticket delta, and the fallback frame name', () => {
    expect(PUBLIC_TICKET_STREAM_EVENT_NAMES).toEqual([
      'INITIAL_SNAPSHOT',
      'TICKET_ISSUED',
      'TICKET_CALLED',
      'TICKET_RECALLED',
      'TICKET_SERVING',
      'TICKET_COMPLETED',
      'TICKET_AUTO_COMPLETED',
      'TICKET_NO_SHOW',
      'queue-progress',
    ]);
  });
});

describe('isPublicTicketStatus', () => {
  it('accepts only the five contract statuses', () => {
    for (const status of ['WAITING', 'CALLING', 'SERVING', 'COMPLETED', 'NO_SHOW']) {
      expect(isPublicTicketStatus(status)).toBe(true);
    }

    for (const status of ['CANCELLED', 'waiting', '', null, undefined, 42]) {
      expect(isPublicTicketStatus(status)).toBe(false);
    }
  });
});

describe('isTerminalTicketStatus', () => {
  it('treats COMPLETED and NO_SHOW as terminal', () => {
    expect(isTerminalTicketStatus('COMPLETED')).toBe(true);
    expect(isTerminalTicketStatus('NO_SHOW')).toBe(true);
  });

  it('does not treat active or unknown statuses as terminal', () => {
    for (const status of ['WAITING', 'CALLING', 'SERVING', 'CANCELLED', null, undefined, 42]) {
      expect(isTerminalTicketStatus(status)).toBe(false);
    }
  });
});

describe('readPublicTicketSnapshot', () => {
  it('projects the allowlisted live fields and drops customer and staff identity', () => {
    const snapshot = readPublicTicketSnapshot({
      eventType: 'TICKET_CALLED',
      ticketCode: TICKET_CODE,
      status: 'CALLING',
      currentServingNumber: 'A-001',
      queuePosition: 1,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 5,
      approachingTurnAlert: false,
      counterLabel: 'Quầy 02',
      alertMessage: 'Số thứ tự [A-001] xin mời đến Quầy 02',
      highPriorityCall: true,
      vibrateAlert: true,
      feedbackToken: 'feedback-secret',
      feedbackExpiresAt: '2026-12-12T08:00:00',
      timestamp: '2026-12-11T08:00:00',
      customerName: 'Nguyễn Văn A',
      customerPhone: '0901234567',
      providerName: 'Bác sĩ Lan',
    });

    expect(snapshot).toEqual({
      ticketCode: TICKET_CODE,
      status: 'CALLING',
      currentServingNumber: 'A-001',
      queuePosition: 1,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 5,
      approachingTurnAlert: false,
      counterLabel: 'Quầy 02',
      alertMessage: 'Số thứ tự [A-001] xin mời đến Quầy 02',
      highPriorityCall: true,
      vibrateAlert: true,
      feedbackToken: 'feedback-secret',
      feedbackExpiresAt: '2026-12-12T08:00:00',
      timestamp: '2026-12-11T08:00:00',
    });
    expect(JSON.stringify(snapshot)).not.toContain('Nguyễn');
    expect(JSON.stringify(snapshot)).not.toContain('0901234567');
    expect(JSON.stringify(snapshot)).not.toContain('Bác sĩ Lan');
  });

  it('returns null when the ticket code or status is missing or invalid', () => {
    expect(readPublicTicketSnapshot(null)).toBeNull();
    expect(readPublicTicketSnapshot('snapshot')).toBeNull();
    expect(readPublicTicketSnapshot([])).toBeNull();
    expect(readPublicTicketSnapshot({})).toBeNull();
    expect(readPublicTicketSnapshot({ ticketCode: TICKET_CODE })).toBeNull();
    expect(readPublicTicketSnapshot({ status: 'WAITING' })).toBeNull();
    expect(readPublicTicketSnapshot({ ticketCode: '', status: 'WAITING' })).toBeNull();
    expect(readPublicTicketSnapshot({ ticketCode: '   ', status: 'WAITING' })).toBeNull();
    expect(readPublicTicketSnapshot({ ticketCode: TICKET_CODE, status: 'CANCELLED' })).toBeNull();
  });

  it('tolerates missing optional counters and flags', () => {
    expect(readPublicTicketSnapshot({ ticketCode: TICKET_CODE, status: 'WAITING' })).toEqual({
      ticketCode: TICKET_CODE,
      status: 'WAITING',
      currentServingNumber: null,
      queuePosition: null,
      peopleAheadCount: null,
      estimatedWaitMinutes: null,
      approachingTurnAlert: null,
      counterLabel: null,
      alertMessage: null,
      highPriorityCall: null,
      vibrateAlert: null,
      feedbackToken: null,
      feedbackExpiresAt: null,
      timestamp: null,
    });
  });

  it('coerces non-finite numbers and wrong-typed optional fields to null instead of rejecting the snapshot', () => {
    expect(
      readPublicTicketSnapshot({
        ticketCode: TICKET_CODE,
        status: 'WAITING',
        currentServingNumber: 123,
        queuePosition: Number.NaN,
        peopleAheadCount: Number.POSITIVE_INFINITY,
        estimatedWaitMinutes: '5',
        approachingTurnAlert: 'yes',
        counterLabel: false,
        alertMessage: { text: 'hello' },
        highPriorityCall: 1,
        vibrateAlert: 'true',
        feedbackToken: 999,
        feedbackExpiresAt: [],
        timestamp: 1700000000,
      })
    ).toEqual({
      ticketCode: TICKET_CODE,
      status: 'WAITING',
      currentServingNumber: null,
      queuePosition: null,
      peopleAheadCount: null,
      estimatedWaitMinutes: null,
      approachingTurnAlert: null,
      counterLabel: null,
      alertMessage: null,
      highPriorityCall: null,
      vibrateAlert: null,
      feedbackToken: null,
      feedbackExpiresAt: null,
      timestamp: null,
    });
  });
});

describe('readPublicTicketSnapshotFromRestPayload', () => {
  it('unwraps the BFF response envelope data field', () => {
    const snapshot = readPublicTicketSnapshotFromRestPayload({
      success: true,
      data: {
        id: 'internal-id',
        ticketCode: TICKET_CODE,
        status: 'SERVING',
        customerPhone: '0901234567',
      },
    });

    expect(snapshot?.ticketCode).toBe(TICKET_CODE);
    expect(snapshot?.status).toBe('SERVING');
    expect(JSON.stringify(snapshot)).not.toContain('0901234567');
    expect(JSON.stringify(snapshot)).not.toContain('internal-id');
  });

  it('accepts a bare ticket payload when the envelope is absent', () => {
    expect(
      readPublicTicketSnapshotFromRestPayload({ ticketCode: TICKET_CODE, status: 'WAITING' })
        ?.status
    ).toBe('WAITING');
  });

  it('returns null for malformed envelopes', () => {
    expect(readPublicTicketSnapshotFromRestPayload(null)).toBeNull();
    expect(readPublicTicketSnapshotFromRestPayload({ data: null })).toBeNull();
    expect(readPublicTicketSnapshotFromRestPayload({ data: 'ticket' })).toBeNull();
  });
});

describe('applyPublicTicketStreamUpdate', () => {
  const previous = requireSnapshot({
    ticketCode: TICKET_CODE,
    status: 'CALLING',
    counterLabel: 'Quầy 02',
  });

  it('replaces the ticket wholesale when the frame carries a valid projection', () => {
    const next = applyPublicTicketStreamUpdate(previous, {
      isReset: false,
      payload: { ticketCode: TICKET_CODE, status: 'SERVING', counterLabel: 'Quầy 01' },
    });

    expect(next).toMatchObject({ status: 'SERVING', counterLabel: 'Quầy 01' });
    expect(next).not.toBe(previous);
  });

  it('clears the ticket for a reset frame without a ticket projection', () => {
    const next = applyPublicTicketStreamUpdate(previous, {
      isReset: true,
      payload: { eventType: 'INITIAL_SNAPSHOT', reason: 'SERVER_RESTART' },
    });

    expect(next).toBeNull();
  });

  it('clears the ticket on a changed boot epoch that carries no projection', () => {
    const next = applyPublicTicketStreamUpdate(previous, {
      isReset: true,
      payload: { eventType: 'queue-progress' },
    });

    expect(next).toBeNull();
  });

  it('keeps the previous ticket for a non-reset delta without a projection', () => {
    const next = applyPublicTicketStreamUpdate(previous, {
      isReset: false,
      payload: { eventType: 'queue-progress' },
    });

    expect(next).toBe(previous);
  });
});

describe('fetchPublicTicketSnapshot', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('fetches one same-origin REST snapshot and projects it', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { ticketCode: TICKET_CODE, status: 'WAITING', peopleAheadCount: 2 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const snapshot = await fetchPublicTicketSnapshot({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      `/api/public/tickets/${TICKET_CODE}?tenantCode=${TENANT_CODE}`,
      expect.objectContaining({ method: 'GET', cache: 'no-store', credentials: 'omit' })
    );
    expect(snapshot).toMatchObject({
      ticketCode: TICKET_CODE,
      status: 'WAITING',
      peopleAheadCount: 2,
    });
  });

  it('throws for a non-2XX snapshot response', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('gone', { status: 410 }));

    await expect(
      fetchPublicTicketSnapshot({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })
    ).rejects.toThrow('410');
  });

  it('throws when the snapshot body is not JSON', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 200 }));

    await expect(
      fetchPublicTicketSnapshot({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })
    ).rejects.toThrow('not valid JSON');
  });

  it('throws when the snapshot payload lacks a valid ticket', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { ticketCode: TICKET_CODE } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(
      fetchPublicTicketSnapshot({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })
    ).rejects.toThrow('invalid');
  });

  it('propagates a network failure so the policy settles to lost', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await expect(
      fetchPublicTicketSnapshot({ tenantCode: TENANT_CODE, ticketCode: TICKET_CODE })
    ).rejects.toThrow('connect ECONNREFUSED');
  });
});

describe('createPublicTicketRecoveryPolicy', () => {
  it('stops in terminal after one terminal snapshot without scheduling a reconnect', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('COMPLETED'));
    const onSnapshot = jest.fn();
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
      onSnapshot,
    });

    const decision = await policy.onClosed(recoveryContext());

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(onSnapshot).toHaveBeenCalledWith(expect.objectContaining({ status: 'COMPLETED' }));
    expect(decision).toEqual({ action: 'terminal' });
  });

  it('reconnects once with lastEventId when an active snapshot has a cursor', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('WAITING'));
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    const decision = await policy.onClosed(recoveryContext(1, 'boot.7'));

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(decision).toEqual({
      action: 'reconnect',
      delayMs: 0,
      url: `${STREAM_URL}&lastEventId=boot.7`,
    });
  });

  it('reconnects from cold start when an active snapshot has no cursor', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('CALLING'));
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    const decision = await policy.onClosed(recoveryContext(1, null));

    expect(decision).toEqual({ action: 'reconnect', delayMs: 0, url: STREAM_URL });
  });

  it('settles to lost when the snapshot fetch fails', async () => {
    const fetchSnapshot = jest.fn(async () => {
      throw new Error('snapshot failed');
    });
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    await expect(policy.onClosed(recoveryContext())).resolves.toEqual({ action: 'lost' });
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('settles to lost on a second CLOSED without fetching another snapshot or reconnecting', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('WAITING'));
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    await expect(policy.onClosed(recoveryContext(1, 'boot.7'))).resolves.toMatchObject({
      action: 'reconnect',
    });
    await expect(policy.onClosed(recoveryContext(2, 'boot.7'))).resolves.toEqual({
      action: 'lost',
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('still settles to lost when the reconnect opened before the second CLOSED', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('WAITING'));
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    await policy.onClosed(recoveryContext(1, 'boot.7'));
    await expect(policy.onClosed(recoveryContext(1, 'boot.8'))).resolves.toEqual({
      action: 'lost',
    });

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
  });

  it('reset() restores the single-snapshot budget after manual Làm mới', async () => {
    const fetchSnapshot = jest.fn(async () => snapshotWithStatus('WAITING'));
    const policy = createPublicTicketRecoveryPolicy({
      tenantCode: TENANT_CODE,
      ticketCode: TICKET_CODE,
      fetchSnapshot,
    });

    await policy.onClosed(recoveryContext(1, null));
    await expect(policy.onClosed(recoveryContext(1, null))).resolves.toEqual({ action: 'lost' });

    policy.reset();

    await expect(policy.onClosed(recoveryContext(1, null))).resolves.toMatchObject({
      action: 'reconnect',
    });
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
  });
});
