import type { LobbyTicket } from '@/lib/sse/lobby';

import {
  computeLobbyVisibleRowCount,
  paginateLobbyColumn,
  sortCallingTickets,
  sortServingTickets,
} from './lobby-board-logic';

function makeTicket(overrides: Partial<LobbyTicket> & { ticketCode: string }): LobbyTicket {
  return {
    ticketCode: overrides.ticketCode,
    serviceName: overrides.serviceName ?? 'Khám tổng quát',
    counterLabel: overrides.counterLabel ?? 'Quầy 01',
    status: overrides.status ?? 'CALLING',
    recallCount: overrides.recallCount ?? 0,
    calledAt: overrides.calledAt ?? null,
    servedAt: overrides.servedAt ?? null,
  };
}

describe('lobby-board-logic', () => {
  it('sorts calling tickets newest calledAt first', () => {
    const sorted = sortCallingTickets([
      makeTicket({ ticketCode: 'A-001', calledAt: '2026-12-17T08:00:00' }),
      makeTicket({ ticketCode: 'A-003', calledAt: '2026-12-17T08:05:00' }),
      makeTicket({ ticketCode: 'A-002', calledAt: '2026-12-17 08:02:00' }),
    ]);

    expect(sorted.map((t) => t.ticketCode)).toEqual(['A-003', 'A-002', 'A-001']);
  });

  it('sorts serving tickets oldest servedAt first', () => {
    const sorted = sortServingTickets([
      makeTicket({ ticketCode: 'B-003', status: 'SERVING', servedAt: '2026-12-17T08:10:00' }),
      makeTicket({ ticketCode: 'B-001', status: 'SERVING', servedAt: '2026-12-17T08:01:00' }),
      makeTicket({ ticketCode: 'B-002', status: 'SERVING', servedAt: '2026-12-17T08:05:00' }),
    ]);

    expect(sorted.map((t) => t.ticketCode)).toEqual(['B-001', 'B-002', 'B-003']);
  });

  it('pages columns independently in groups of 4 cards', () => {
    const tickets = Array.from({ length: 6 }).map((...args) =>
      makeTicket({ ticketCode: `A-00${args[1] + 1}` })
    );

    const page0 = paginateLobbyColumn(tickets, 0);
    expect(page0.pageCount).toBe(2);
    expect(page0.totalCount).toBe(6);
    expect(page0.items.map((t) => t.ticketCode)).toEqual(['A-001', 'A-002', 'A-003', 'A-004']);

    const page1 = paginateLobbyColumn(tickets, 1);
    expect(page1.pageIndex).toBe(1);
    expect(page1.items.map((t) => t.ticketCode)).toEqual(['A-005', 'A-006']);

    const wrapped = paginateLobbyColumn(tickets, 2);
    expect(wrapped.pageIndex).toBe(0);
  });

  it('shrinks visible row count to the larger column when fewer than 4 cards are visible', () => {
    expect(computeLobbyVisibleRowCount(0, 0)).toBe(1);
    expect(computeLobbyVisibleRowCount(2, 1)).toBe(2);
    expect(computeLobbyVisibleRowCount(1, 3)).toBe(3);
    expect(computeLobbyVisibleRowCount(4, 2)).toBe(4);
    expect(computeLobbyVisibleRowCount(6, 5)).toBe(4);
  });
});
