import { act, render, screen } from '@testing-library/react';

import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { TICKET_LEDGER_STORAGE_KEY } from '@/lib/ledger/ticket-ledger';
import { createMockEventSourceHarness } from '@/lib/testing/mock-event-source';

import { PerforatedTicketView } from './perforated-ticket-view';

function makeTicket(overrides: Partial<ProjectedPublicTicket> = {}): ProjectedPublicTicket {
  return {
    ticketCode: 'A-042',
    sequenceNumber: 42,
    workDate: '2026-12-17',
    serviceId: 'svc-1',
    serviceCode: 'SVC-01',
    serviceName: 'Khám tổng quát',
    serviceStandardDuration: 15,
    appointmentCode: null,
    receptionPointId: 'rp-1',
    receptionPointName: 'Quầy tiếp đón chính',
    counterLabel: null,
    recallCount: 0,
    version: 1,
    autoCompleted: false,
    actualDuration: null,
    customerType: 'WALK_IN',
    status: 'WAITING',
    currentServingNumber: 'A-039',
    queuePosition: 3,
    peopleAheadCount: 2,
    estimatedWaitMinutes: 30,
    approachingTurnAlert: true,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: '2026-12-17T08:00:00',
    calledAt: null,
    servedAt: null,
    completedAt: null,
    ...overrides,
  };
}

describe('PerforatedTicketView', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders perforated card metrics, approaching alert, and updates live via SSE to COMPLETED with transient feedbackToken', () => {
    const harness = createMockEventSourceHarness();
    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket()}
        eventSourceFactory={harness.factory}
      />
    );

    expect(screen.getByText('A-042')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Vãng lai')).toBeInTheDocument();
    expect(screen.getByText('30 phút')).toBeInTheDocument();
    expect(screen.getByText('A-039')).toBeInTheDocument();
    expect(screen.getByText(/Sắp đến lượt của bạn/)).toBeInTheDocument();

    const source = harness.sources[0];
    expect(source).toBeDefined();

    // Live CALLING update
    act(() => {
      source?.emitOpen();
      source?.emitEvent(
        'TICKET_CALLED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'CALLING',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
          approachingTurnAlert: false,
        }),
        'boot-1:2'
      );
    });

    expect(screen.getByText(/Quầy phục vụ: Phòng 201/)).toBeInTheDocument();

    // Live COMPLETED update with transient feedbackToken closes stream cleanly
    act(() => {
      source?.emitEvent(
        'TICKET_COMPLETED',
        JSON.stringify({
          ticketCode: 'A-042',
          status: 'COMPLETED',
          counterLabel: 'Phòng 201',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          currentServingNumber: 'A-042',
          feedbackToken: 'fb-one-time-999',
        }),
        'boot-1:3'
      );
    });

    expect(source?.closed).toBe(true);
    const feedbackLink = screen.getByRole('link', { name: /Đánh giá trải nghiệm/ });
    expect(feedbackLink).toHaveAttribute('href', '/clinic-sai-gon/feedback/fb-one-time-999');
    expect(feedbackLink).toHaveAttribute('rel', 'noreferrer');

    // Prominent primary button-styled link with >= 44px (min-h-12 = 48px) touch target
    expect(feedbackLink).toHaveTextContent(/Đánh giá trải nghiệm/);
    expect(feedbackLink.className).toContain('min-h-12');
    expect(feedbackLink.className).toContain('w-full');
    expect(feedbackLink.className).toContain('justify-center');
    expect(feedbackLink.className).toContain('bg-nt-tenant-brand');
    expect(feedbackLink.className).toContain('text-nt-tenant-brand-contrast');
    expect(feedbackLink.className).toContain('font-semibold');

    // Verify feedbackToken is NEVER persisted in localStorage or sessionStorage
    expect(window.localStorage.getItem(TICKET_LEDGER_STORAGE_KEY)).not.toContain('fb-one-time-999');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('renders the COMPLETED feedback CTA as a prominent accessible link for an initial completed ticket', () => {
    render(
      <PerforatedTicketView
        tenantSlug="clinic-sai-gon"
        tenantName="Phòng khám Sài Gòn"
        initialTicket={makeTicket({
          status: 'COMPLETED',
          currentServingNumber: 'A-042',
          peopleAheadCount: 0,
          estimatedWaitMinutes: 0,
          approachingTurnAlert: false,
          feedbackToken: 'fb-direct-123',
        })}
      />
    );

    const feedbackLink = screen.getByRole('link', { name: /Đánh giá trải nghiệm/ });
    expect(feedbackLink).toHaveAttribute('href', '/clinic-sai-gon/feedback/fb-direct-123');
    expect(feedbackLink).toHaveTextContent('Đánh giá trải nghiệm');
    expect(feedbackLink.className).toContain('min-h-12');
    expect(feedbackLink.className).toContain('bg-nt-tenant-brand');
    expect(feedbackLink.className).toContain('text-nt-tenant-brand-contrast');
    expect(window.localStorage.getItem(TICKET_LEDGER_STORAGE_KEY)).not.toContain('fb-direct-123');
    expect(window.sessionStorage.length).toBe(0);
  });

  it.each([null, '', '   '])(
    'hides the COMPLETED feedback CTA when feedbackToken is %j',
    (feedbackToken) => {
      render(
        <PerforatedTicketView
          tenantSlug="clinic-sai-gon"
          tenantName="Phòng khám Sài Gòn"
          initialTicket={makeTicket({
            status: 'COMPLETED',
            currentServingNumber: 'A-042',
            peopleAheadCount: 0,
            estimatedWaitMinutes: 0,
            approachingTurnAlert: false,
            feedbackToken,
          })}
        />
      );

      expect(screen.queryByRole('link', { name: /Đánh giá trải nghiệm/ })).not.toBeInTheDocument();
    }
  );
});
