import {
  clearTicketAccessToken,
  readTicketAccessToken,
  saveTicketAccessToken,
} from './ticket-access-token';

describe('ticket-access-token sessionStorage helper', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('saves, reads, and clears capability tokens scoped by tenant and ticket code', () => {
    saveTicketAccessToken('clinic-alpha', 'a-001', 'NTTK.payload.sig');

    expect(readTicketAccessToken('CLINIC-ALPHA', 'A-001')).toBe('NTTK.payload.sig');
    expect(readTicketAccessToken('clinic-beta', 'A-001')).toBeNull();
    expect(readTicketAccessToken('clinic-alpha', 'A-002')).toBeNull();

    clearTicketAccessToken('clinic-alpha', 'A-001');
    expect(readTicketAccessToken('clinic-alpha', 'A-001')).toBeNull();
  });

  it('ignores blank tokens or identifiers', () => {
    saveTicketAccessToken('clinic-alpha', 'A-001', '   ');
    saveTicketAccessToken('', 'A-001', 'NTTK.payload.sig');
    saveTicketAccessToken('clinic-alpha', '', 'NTTK.payload.sig');

    expect(readTicketAccessToken('clinic-alpha', 'A-001')).toBeNull();
  });
});
