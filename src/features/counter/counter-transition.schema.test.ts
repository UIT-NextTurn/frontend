import {
  callNextRequestSchema,
  serveTicketRequestSchema,
  ticketTransitionRequestSchema,
} from './counter-transition.schema';

describe('counter transition payload schemas', () => {
  it('accepts valid call-next payloads, trims fields, and drops unknown keys', () => {
    const parsed = callNextRequestSchema.parse({
      serviceId: '  svc-1  ',
      counterStaffId: ' staff-1 ',
      counterLabel: '  Quầy 02  ',
      expectedVersion: 99,
    });

    expect(parsed).toEqual({
      serviceId: 'svc-1',
      counterStaffId: 'staff-1',
      counterLabel: 'Quầy 02',
    });
  });

  it('rejects blank serviceId and overlong counter labels', () => {
    expect(callNextRequestSchema.safeParse({ serviceId: '   ' }).success).toBe(false);
    expect(
      callNextRequestSchema.safeParse({ serviceId: 'svc-1', counterLabel: 'x'.repeat(51) }).success
    ).toBe(false);
    expect(callNextRequestSchema.safeParse(null).success).toBe(false);
  });

  it('accepts ticket transition fields and rejects invalid versions', () => {
    expect(
      ticketTransitionRequestSchema.parse({
        expectedVersion: 3,
        counterLabel: ' Phòng 201 ',
      })
    ).toEqual({ expectedVersion: 3, counterLabel: 'Phòng 201' });

    expect(ticketTransitionRequestSchema.parse({})).toEqual({});
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: -1 }).success).toBe(false);
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: 1.5 }).success).toBe(false);
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: '2' }).success).toBe(false);
  });

  it('accepts serve fields with optional providerId and expectedVersion', () => {
    expect(
      serveTicketRequestSchema.parse({
        providerId: ' provider-1 ',
        expectedVersion: 4,
        counterLabel: 'ignored',
      })
    ).toEqual({ providerId: 'provider-1', expectedVersion: 4 });

    expect(serveTicketRequestSchema.parse({})).toEqual({});
    expect(serveTicketRequestSchema.safeParse({ providerId: '  ' }).success).toBe(false);
    expect(serveTicketRequestSchema.safeParse({ providerId: 'p'.repeat(101) }).success).toBe(false);
  });
});
