/** @jest-environment node */

import {
  projectLobbyDisplayResponse,
  projectPublicTicketListResponse,
  projectPublicTicketResponse,
} from './public-projections';

describe('public-projections', () => {
  it('strips PII and staff identity from Lobby Display responses while keeping ordering and card fields', () => {
    const projected = projectLobbyDisplayResponse({
      tenantCode: 'clinic-sai-gon',
      workDate: '2026-12-17',
      generatedAt: '2026-12-17T08:00:00',
      secretInternalFlag: true,
      callingTickets: [
        {
          ticketCode: 'A-042',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Phòng 201',
          status: 'CALLING',
          recallCount: 1,
          calledAt: '2026-12-17T07:59:00',
          servedAt: null,
          customerName: 'Nguyễn Văn A',
          customerPhone: '0901234567',
          providerId: 'prov-1',
          providerName: 'Bác sĩ Lan',
          counterStaffId: 'staff-1',
          counterStaffName: 'Lễ tân An',
        },
      ],
      servingTickets: [
        {
          ticketCode: 'A-040',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Phòng 202',
          status: 'SERVING',
          recallCount: 0,
          calledAt: '2026-12-17T07:50:00',
          servedAt: '2026-12-17T07:52:00',
          customerName: 'Trần Thị B',
          customerPhone: '0912345678',
          providerName: 'Bác sĩ Minh',
        },
      ],
    });

    expect(projected).toEqual({
      tenantCode: 'clinic-sai-gon',
      workDate: '2026-12-17',
      generatedAt: '2026-12-17T08:00:00',
      callingTickets: [
        {
          ticketCode: 'A-042',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Phòng 201',
          status: 'CALLING',
          recallCount: 1,
          calledAt: '2026-12-17T07:59:00',
          servedAt: null,
        },
      ],
      servingTickets: [
        {
          ticketCode: 'A-040',
          serviceName: 'Khám tổng quát',
          counterLabel: 'Phòng 202',
          status: 'SERVING',
          recallCount: 0,
          calledAt: '2026-12-17T07:50:00',
          servedAt: '2026-12-17T07:52:00',
        },
      ],
    });
    expect(JSON.stringify(projected)).not.toContain('Nguyễn Văn A');
    expect(JSON.stringify(projected)).not.toContain('0901234567');
    expect(JSON.stringify(projected)).not.toContain('Bác sĩ Lan');
    expect(JSON.stringify(projected)).not.toContain('Lễ tân An');
  });

  it('strips customer and staff PII from Public Queue Ticket responses while passing feedbackToken transiently', () => {
    const projected = projectPublicTicketResponse({
      id: 'ticket-uuid-1',
      ticketCode: 'A-042',
      sequenceNumber: 42,
      workDate: '2026-12-17',
      serviceId: 'svc-1',
      serviceCode: 'SVC-01',
      serviceName: 'Khám tổng quát',
      serviceStandardDuration: 15,
      appointmentId: 'apt-uuid-1',
      appointmentCode: 'APT-20261217-0001',
      receptionPointId: 'rp-1',
      receptionPointName: 'Quầy tiếp đón sảnh A',
      counterLabel: 'Phòng 201',
      recallCount: 1,
      version: 3,
      autoCompleted: false,
      actualDuration: 12,
      customerType: 'APPOINTMENT',
      status: 'COMPLETED',
      currentServingNumber: 'A-042',
      queuePosition: 0,
      peopleAheadCount: 0,
      estimatedWaitMinutes: 0,
      approachingTurnAlert: false,
      feedbackToken: 'fb-transient-token',
      feedbackExpiresAt: '2026-12-18T08:12:00',
      issuedAt: '2026-12-17T07:45:00',
      calledAt: '2026-12-17T07:55:00',
      servedAt: '2026-12-17T08:00:00',
      completedAt: '2026-12-17T08:12:00',
      customerName: 'Nguyễn Văn A',
      customerPhone: '0901234567',
      providerId: 'prov-1',
      providerName: 'Bác sĩ Lan',
      counterStaffId: 'staff-1',
      counterStaffName: 'Lễ tân An',
    });

    expect(projected).not.toBeNull();
    expect(projected?.ticketCode).toBe('A-042');
    expect(projected?.customerType).toBe('APPOINTMENT');
    expect(projected?.feedbackToken).toBe('fb-transient-token');
    expect(projected).not.toHaveProperty('customerName');
    expect(projected).not.toHaveProperty('customerPhone');
    expect(projected).not.toHaveProperty('providerId');
    expect(projected).not.toHaveProperty('providerName');
    expect(projected).not.toHaveProperty('counterStaffId');
    expect(projected).not.toHaveProperty('counterStaffName');
  });

  it('rejects malformed tickets and filters invalid items in list projections', () => {
    expect(projectPublicTicketResponse(null)).toBeNull();
    expect(projectPublicTicketResponse({ ticketCode: 'A-001', status: 'UNKNOWN' })).toBeNull();
    expect(projectPublicTicketListResponse('not-an-array')).toEqual([]);

    const list = projectPublicTicketListResponse([
      { ticketCode: 'A-001', status: 'WAITING', customerPhone: '0901234567' },
      { ticketCode: '', status: 'WAITING' },
      { ticketCode: 'A-002', status: 'CALLING', customerName: 'Ẩn danh' },
    ]);

    expect(list).toHaveLength(2);
    expect(list[0]?.ticketCode).toBe('A-001');
    expect(list[0]).not.toHaveProperty('customerPhone');
    expect(list[1]?.ticketCode).toBe('A-002');
    expect(list[1]).not.toHaveProperty('customerName');
  });

  it('preserves optional ticketAccessToken when present on issued or recovered tickets', () => {
    const projected = projectPublicTicketResponse({
      ticketCode: 'A-010',
      status: 'WAITING',
      ticketAccessToken: 'NTTK.issued.signature',
      customerPhone: '0901234567',
    });

    expect(projected?.ticketAccessToken).toBe('NTTK.issued.signature');
    expect(projected).not.toHaveProperty('customerPhone');
  });

  it('omits ticketAccessToken when absent or empty and coerces malformed optional fields to null', () => {
    const projected = projectPublicTicketResponse({
      ticketCode: 'A-011',
      status: 'WAITING',
      sequenceNumber: Number.NaN,
      serviceStandardDuration: Number.POSITIVE_INFINITY,
      autoCompleted: 'no',
      customerType: 'VIP',
      queuePosition: 'first',
      approachingTurnAlert: 1,
      ticketAccessToken: '',
      customerName: 'Nguyễn Văn B',
    });

    expect(projected).not.toBeNull();
    expect(projected).not.toHaveProperty('ticketAccessToken');
    expect(projected).not.toHaveProperty('customerName');
    expect(projected?.sequenceNumber).toBeNull();
    expect(projected?.serviceStandardDuration).toBeNull();
    expect(projected?.autoCompleted).toBeNull();
    expect(projected?.customerType).toBeNull();
    expect(projected?.queuePosition).toBeNull();
    expect(projected?.approachingTurnAlert).toBeNull();

    expect(projectPublicTicketResponse({ ticketCode: '   ', status: 'WAITING' })).toBeNull();
    expect(projectPublicTicketResponse([])).toBeNull();
  });
});
