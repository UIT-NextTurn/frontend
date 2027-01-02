import {
  render as rtlRender,
  screen,
  waitFor,
  within,
  type RenderOptions,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';

import type { CounterBoardTicket, CounterService, CounterTicket } from './counter-snapshot.schema';
import { CallingTicketCard, ServingTicketCard, WaitingTicketCard } from './counter-ticket-cards';
import { CounterKanbanBoard, type CounterKanbanBoardProps } from './counter-kanban-board';

function TooltipWrapper({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={0} disableHoverableContent={false}>
      {children}
    </TooltipProvider>
  );
}

function render(ui: ReactElement, options?: RenderOptions) {
  return rtlRender(ui, { wrapper: TooltipWrapper, ...options });
}

function makeTicket(overrides: Partial<CounterBoardTicket> = {}): CounterBoardTicket {
  return {
    id: 't-1',
    ticketCode: 'A-001',
    sequenceNumber: 1,
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    customerType: 'WALK_IN',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    status: 'WAITING',
    priorityScore: 5,
    waitingMinutes: 4,
    recallCount: 0,
    version: 2,
    autoCompleted: false,
    actualDuration: null,
    counterStaffId: null,
    counterStaffName: null,
    counterLabel: null,
    providerId: null,
    providerName: null,
    issuedAt: null,
    calledAt: null,
    servedAt: null,
    completedAt: null,
    callEligible: null,
    callIneligibilityReason: null,
    ...overrides,
  };
}

const callingOther = makeTicket({
  id: 't-call-1',
  ticketCode: 'B-001',
  status: 'CALLING',
  customerType: 'WALK_IN',
  counterStaffId: 'cs-2',
  counterStaffName: 'Trần Văn B',
  counterLabel: 'Phòng 201',
  recallCount: 3,
});
const callingMine = makeTicket({
  id: 't-call-2',
  ticketCode: 'B-002',
  status: 'CALLING',
  customerType: 'APPOINTMENT',
  counterStaffId: 'cs-1',
  counterStaffName: 'Lê Minh',
  counterLabel: 'Quầy 02',
});
const servingTicket = makeTicket({
  id: 't-serve-1',
  ticketCode: 'C-001',
  status: 'SERVING',
  counterStaffId: 'cs-1',
  counterStaffName: 'Lê Minh',
  providerName: 'Bác sĩ Lan',
  version: 7,
});
const waitingAppointment = makeTicket({
  id: 't-wait-1',
  ticketCode: 'D-002',
  status: 'WAITING',
  customerType: 'APPOINTMENT',
  priorityScore: 100,
  waitingMinutes: 2,
});
const waitingWalkIn = makeTicket({
  id: 't-wait-2',
  ticketCode: 'D-001',
  status: 'WAITING',
  customerType: 'WALK_IN',
  priorityScore: 5,
});
const waitingLocked = makeTicket({
  id: 't-wait-3',
  ticketCode: 'D-003',
  status: 'WAITING',
  customerType: 'APPOINTMENT',
  callEligible: false,
  callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
});

function buildBoardProps(
  overrides: Partial<CounterKanbanBoardProps> = {}
): CounterKanbanBoardProps {
  return {
    callingTickets: [callingOther, callingMine],
    servingTickets: [servingTicket],
    waitingTickets: [waitingAppointment, waitingWalkIn, waitingLocked],
    localClaim: { ticketId: 't-call-2', counterStaffId: 'cs-1' },
    deskCallLabel: 'Quầy 09',
    isBusy: false,
    onRecall: jest.fn(),
    onServe: jest.fn(),
    onComplete: jest.fn(),
    onNoShow: jest.fn(),
    ...overrides,
  };
}

describe('CounterKanbanBoard', () => {
  it('renders the three Vietnamese columns and pins the claimed CALLING card first', () => {
    render(<CounterKanbanBoard {...buildBoardProps()} />);

    expect(screen.getByRole('heading', { name: 'Đang gọi' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đang phục vụ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đang chờ' })).toBeInTheDocument();

    const callingCards = screen.getAllByTestId(/^calling-card-/);
    expect(callingCards.map((card) => card.dataset.ticketId)).toEqual(['t-call-2', 't-call-1']);
    expect(screen.getByTestId('calling-card-t-call-2')).toHaveAttribute('data-claimed', 'true');
    expect(screen.getByTestId('calling-card-t-call-1')).toHaveAttribute('data-claimed', 'false');

    expect(
      within(screen.getByTestId('calling-card-t-call-2')).getByText('Của bạn')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('calling-card-t-call-1')).queryByText('Của bạn')
    ).not.toBeInTheDocument();
  });

  it('renders every CALLING clerk name, called label badge, and inline diff note', () => {
    render(<CounterKanbanBoard {...buildBoardProps()} />);

    const otherCard = screen.getByTestId('calling-card-t-call-1');
    expect(within(otherCard).getByText('Trần Văn B')).toBeInTheDocument();
    expect(within(otherCard).getByText('Phòng 201')).toBeInTheDocument();
    const otherDiffNote = within(otherCard).getByTestId('call-label-diff-note');
    expect(otherDiffNote).toHaveTextContent('Quầy 09');
    const otherDl = otherCard.querySelector('dl');
    expect(otherDl).not.toBeNull();
    expect(Array.from(otherDl!.children).map((child) => child.tagName)).toEqual(['DIV', 'DIV']);
    expect(otherDiffNote.closest('dl')).toBeNull();
    expect(otherDl?.nextElementSibling).toBe(otherDiffNote);

    const mineCard = screen.getByTestId('calling-card-t-call-2');
    expect(within(mineCard).getByText('Lê Minh')).toBeInTheDocument();
    expect(within(mineCard).getByText('Quầy 02')).toBeInTheDocument();
    expect(within(mineCard).getByTestId('call-label-diff-note')).toBeInTheDocument();

    expect(screen.queryByText('Hủy', { exact: false })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Bỏ qua/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chuyển giao/i })).not.toBeInTheDocument();
  });

  it('shows no diff note when the desk input matches the called label', () => {
    render(<CounterKanbanBoard {...buildBoardProps({ deskCallLabel: 'Phòng 201' })} />);

    expect(
      within(screen.getByTestId('calling-card-t-call-1')).queryByTestId('call-label-diff-note')
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('calling-card-t-call-2')).getByTestId('call-label-diff-note')
    ).toBeInTheDocument();
  });

  it('triggers CALLING actions and disables them while a mutation is in flight', async () => {
    const user = userEvent.setup();
    const props = buildBoardProps();
    const { rerender } = render(<CounterKanbanBoard {...props} />);

    const card = screen.getByTestId('calling-card-t-call-1');
    await user.click(within(card).getByRole('button', { name: 'Gọi lại' }));
    await user.click(within(card).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    await user.click(within(card).getByRole('button', { name: 'Vắng mặt' }));

    expect(props.onRecall).toHaveBeenCalledWith(callingOther);
    expect(props.onServe).toHaveBeenCalledWith(callingOther);
    expect(props.onNoShow).toHaveBeenCalledWith(callingOther);

    rerender(<CounterKanbanBoard {...props} isBusy />);
    for (const label of ['Gọi lại', 'Tiếp nhận phục vụ', 'Vắng mặt', 'Hoàn thành']) {
      for (const button of screen.getAllByRole('button', { name: label })) {
        expect(button).toBeDisabled();
      }
    }
  });

  it('renders internal Service Point names, live timer, and COMPLETE action for SERVING cards', async () => {
    const user = userEvent.setup();
    const servingWithTime = { ...servingTicket, servedAt: '2026-12-20 09:59:00' };
    const props = buildBoardProps({
      servingTickets: [servingWithTime],
      serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 0),
    });
    render(<CounterKanbanBoard {...props} />);

    const card = screen.getByTestId('serving-card-t-serve-1');
    expect(within(card).getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(within(card).getByTestId('serving-timer-content-t-serve-1')).toHaveTextContent('01:00');

    await user.click(within(card).getByRole('button', { name: 'Hoàn thành' }));
    expect(props.onComplete).toHaveBeenCalledWith(servingWithTime);
  });

  it('preserves backend priority order and marks APPOINTMENT or locked WAITING cards', () => {
    render(<CounterKanbanBoard {...buildBoardProps()} />);

    const waitingCards = screen.getAllByTestId(/^waiting-card-/);
    expect(waitingCards.map((card) => card.dataset.ticketId)).toEqual([
      't-wait-1',
      't-wait-2',
      't-wait-3',
    ]);

    const appointmentCard = screen.getByTestId('waiting-card-t-wait-1');
    expect(appointmentCard).toHaveAttribute('data-appointment', 'true');
    expect(appointmentCard.className).toContain('border-l-[3px]');
    expect(appointmentCard.className).toContain('border-l-nt-brand');
    expect(within(appointmentCard).getByText('Đặt hẹn')).toBeInTheDocument();

    const walkInCard = screen.getByTestId('waiting-card-t-wait-2');
    expect(walkInCard).toHaveAttribute('data-appointment', 'false');
    expect(walkInCard.className).not.toContain('border-l-[3px]');
    expect(walkInCard).not.toHaveAttribute('aria-disabled');
    expect(within(walkInCard).queryByText('Đặt hẹn')).not.toBeInTheDocument();

    const lockedCard = screen.getByTestId('waiting-card-t-wait-3');
    expect(lockedCard).toHaveAttribute('data-locked', 'true');
    expect(lockedCard).not.toHaveAttribute('aria-disabled');
    expect(lockedCard.className).not.toContain('opacity-60');
    expect(lockedCard.className).toContain('bg-nt-paper');
    expect(lockedCard.className).toContain('border-dashed');
    expect(lockedCard.className).toContain('border-nt-rule-strong');
    expect(lockedCard.className).toContain('cursor-not-allowed');
    expect(within(lockedCard).getByText('D-003').className).toContain('text-nt-ink-muted');
    expect(within(lockedCard).getByText('Điểm phục vụ đặt hẹn đang bận')).toBeInTheDocument();
  });

  it('does not render Gọi số tiếp theo inside the growing WAITING column', () => {
    render(<CounterKanbanBoard {...buildBoardProps()} />);

    expect(screen.queryByRole('button', { name: 'Gọi số tiếp theo' })).not.toBeInTheDocument();
  });

  it('renders empty states when all columns are empty', () => {
    render(
      <CounterKanbanBoard
        {...buildBoardProps({ callingTickets: [], servingTickets: [], waitingTickets: [] })}
      />
    );

    expect(screen.getByText('Chưa có phiếu đang gọi')).toBeInTheDocument();
    expect(screen.getByText('Chưa có phiếu đang phục vụ')).toBeInTheDocument();
    expect(screen.getByText('Hàng chờ trống')).toBeInTheDocument();
  });

  it('shows the appointed Service Point on CALLING cards with providerId only', () => {
    const appointed = makeTicket({
      id: 't-call-app',
      ticketCode: 'B-009',
      status: 'CALLING',
      customerType: 'APPOINTMENT',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
    });
    const appointedUnnamed = makeTicket({
      id: 't-call-app-2',
      ticketCode: 'B-010',
      status: 'CALLING',
      customerType: 'APPOINTMENT',
      providerId: 'sp-other',
      providerName: null,
    });
    render(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [appointed, appointedUnnamed, callingOther],
        })}
      />
    );

    const appointedCard = screen.getByTestId('calling-card-t-call-app');
    expect(appointedCard).toHaveAttribute('data-appointed', 'true');
    expect(within(appointedCard).getByText('Đặt hẹn: Bác sĩ Lan')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('calling-card-t-call-app-2')).getByText('Đặt hẹn: Chưa phân công')
    ).toBeInTheDocument();
    expect(screen.getByTestId('calling-card-t-call-1')).toHaveAttribute('data-appointed', 'false');
    expect(
      within(screen.getByTestId('calling-card-t-call-1')).queryByTestId(
        'calling-appointed-provider'
      )
    ).not.toBeInTheDocument();
  });

  it('renders default timer placeholder and standalone card branches', () => {
    const onComplete = jest.fn();
    const registerRef = jest.fn();
    const { rerender } = render(
      <CallingTicketCard
        ticket={callingOther}
        isClaimed={false}
        deskCallLabel="Phòng 201"
        isBusy={false}
        onRecall={jest.fn()}
        onServe={jest.fn()}
        onNoShow={jest.fn()}
        registerRef={registerRef}
      />
    );
    expect(registerRef).toHaveBeenCalledWith('t-call-1', expect.any(HTMLDivElement));
    expect(screen.getByTestId('calling-card-t-call-1')).toHaveAttribute('role', 'region');

    rerender(<ServingTicketCard ticket={servingTicket} isBusy={false} onComplete={onComplete} />);
    expect(screen.getByTestId('serving-card-t-serve-1')).toHaveAttribute('role', 'region');
    expect(screen.getByTestId('serving-timer-t-serve-1')).toHaveTextContent('--:--');
    expect(screen.getByTestId('serving-timer-content-t-serve-1')).toHaveAttribute(
      'data-tone',
      'normal'
    );

    rerender(<WaitingTicketCard ticket={waitingLocked} />);
    expect(screen.getByText('Điểm phục vụ đặt hẹn đang bận')).toBeInTheDocument();
  });

  it('keeps Vắng mặt inside a locked aria-disabled wrapper with an accessible hoverable and Escape-dismissible tooltip until the gate unlocks', async () => {
    const user = userEvent.setup();
    const lockedCall = makeTicket({
      id: 't-call-locked',
      ticketCode: 'B-020',
      status: 'CALLING',
      recallCount: 0,
      calledAt: '2026-12-20 09:58:00',
    });
    const { rerender } = render(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [lockedCall],
          serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 59),
        })}
      />
    );

    const lockedCard = screen.getByTestId('calling-card-t-call-locked');
    const lockedButton = within(lockedCard).getByRole('button', { name: 'Vắng mặt' });
    expect(lockedButton).toHaveAttribute('aria-disabled', 'true');
    expect(lockedButton).toBeEnabled();
    expect(lockedButton).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(
      within(lockedCard).queryByText('Chưa đủ điều kiện vắng mặt', { selector: 'p' })
    ).toBeNull();

    await user.hover(lockedButton);
    const tooltip = await screen.findByRole('tooltip');
    const tooltipContent = screen.getByTestId('no-show-tooltip-t-call-locked');
    expect(tooltip).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
    expect(lockedButton).toHaveAttribute('aria-describedby', tooltip.id);
    expect(tooltipContent.className).not.toContain('pointer-events-none');

    await user.hover(tooltipContent);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    });

    await user.unhover(lockedButton);

    rerender(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [lockedCall],
          serverNowMs: Date.UTC(2026, 11, 20, 10, 1, 0),
        })}
      />
    );
    const unlockedButton = within(screen.getByTestId('calling-card-t-call-locked')).getByRole(
      'button',
      {
        name: 'Vắng mặt',
      }
    );
    expect(unlockedButton).toBeEnabled();
    expect(unlockedButton).not.toHaveAttribute('aria-disabled');
    await user.hover(unlockedButton);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('exposes Alt+ aria-keyshortcuts when enabled, omits them when disabled, and keeps visible focus rings', () => {
    const { rerender } = render(<CounterKanbanBoard {...buildBoardProps()} />);

    const callingCard = screen.getByTestId('calling-card-t-call-1');
    const recall = within(callingCard).getByRole('button', { name: 'Gọi lại' });
    const serve = within(callingCard).getByRole('button', { name: 'Tiếp nhận phục vụ' });
    const noShow = within(callingCard).getByRole('button', { name: 'Vắng mặt' });
    expect(recall).toHaveAttribute('aria-keyshortcuts', 'Alt+R');
    expect(serve).toHaveAttribute('aria-keyshortcuts', 'Alt+S');
    expect(noShow).toHaveAttribute('aria-keyshortcuts', 'Alt+N');
    expect(recall.className).toContain('focus-visible:outline-2');
    expect(serve.className).toContain('focus-visible:outline-2');
    expect(noShow.className).toContain('focus-visible:outline-2');

    const servingCard = screen.getByTestId('serving-card-t-serve-1');
    const selectServing = within(servingCard).getByRole('button', { name: 'Chọn phiếu C-001' });
    const complete = within(servingCard).getByRole('button', { name: 'Hoàn thành' });
    expect(servingCard).toHaveAttribute('data-card-status', 'SERVING');
    expect(servingCard).not.toHaveAttribute('tabindex');
    expect(selectServing).toHaveAttribute('aria-pressed', 'false');
    expect(selectServing.className).toContain('focus-visible:outline-2');
    expect(selectServing.className).toContain('focus-visible:outline-offset-2');
    expect(selectServing.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(selectServing.className).not.toContain('focus-visible:outline-none');
    expect(selectServing.className).not.toContain('focus-visible:ring-');
    expect(complete).not.toHaveAttribute('aria-keyshortcuts');
    expect(complete.className).toContain('focus-visible:outline-2');

    rerender(<CounterKanbanBoard {...buildBoardProps({ selectedServingTicketId: 't-serve-1' })} />);
    const selectedServingCard = screen.getByTestId('serving-card-t-serve-1');
    expect(
      within(selectedServingCard).getByRole('button', { name: 'Chọn phiếu C-001' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(selectedServingCard).getByRole('button', { name: 'Hoàn thành' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Alt+C'
    );

    rerender(
      <CounterKanbanBoard
        {...buildBoardProps({ selectedServingTicketId: 't-serve-1', shortcutsEnabled: false })}
      />
    );
    const disabledCallingCard = screen.getByTestId('calling-card-t-call-1');
    expect(
      within(disabledCallingCard).getByRole('button', { name: 'Gọi lại' })
    ).not.toHaveAttribute('aria-keyshortcuts');
    expect(
      within(disabledCallingCard).getByRole('button', { name: 'Tiếp nhận phục vụ' })
    ).not.toHaveAttribute('aria-keyshortcuts');
    expect(
      within(disabledCallingCard).getByRole('button', { name: 'Vắng mặt' })
    ).not.toHaveAttribute('aria-keyshortcuts');
    expect(
      within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
        name: 'Hoàn thành',
      })
    ).not.toHaveAttribute('aria-keyshortcuts');
  });

  it('styles Vắng mặt with the destructive variant while keeping locked state and tooltip intact', async () => {
    const user = userEvent.setup();
    const lockedCall = makeTicket({
      id: 't-call-locked',
      ticketCode: 'B-020',
      status: 'CALLING',
      recallCount: 0,
      calledAt: '2026-12-20 09:58:00',
    });
    render(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [callingOther, lockedCall],
          serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 0),
        })}
      />
    );

    const unlockedNoShow = within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
      name: 'Vắng mặt',
    });
    expect(unlockedNoShow.className).toContain('bg-nt-crimson-ink');
    expect(unlockedNoShow).not.toHaveAttribute('aria-disabled');

    const lockedCard = screen.getByTestId('calling-card-t-call-locked');
    const lockedNoShow = within(lockedCard).getByRole('button', { name: 'Vắng mặt' });
    expect(lockedNoShow.className).toContain('bg-nt-crimson-ink');
    expect(lockedNoShow).toHaveAttribute('aria-disabled', 'true');
    await user.hover(lockedNoShow);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Chưa đủ điều kiện vắng mặt');
  });

  it('shows spinner, pending label, and aria-busy only on the active pending button while disabling siblings', () => {
    const props = buildBoardProps();
    const { rerender } = render(
      <CounterKanbanBoard
        {...props}
        isBusy
        pendingAction={{ type: 'recall', ticketId: 't-call-1' }}
      />
    );
    const card1 = screen.getByTestId('calling-card-t-call-1');
    const card2 = screen.getByTestId('calling-card-t-call-2');
    const recallBtn = within(card1).getByRole('button', { name: 'Đang gọi lại…' });
    expect(recallBtn).toBeDisabled();
    expect(recallBtn).toHaveAttribute('aria-busy', 'true');
    expect(recallBtn.querySelector('svg.animate-spin')).not.toBeNull();
    const otherRecall = within(card2).getByRole('button', { name: 'Gọi lại' });
    expect(otherRecall).toBeDisabled();
    expect(otherRecall).not.toHaveAttribute('aria-busy');
    expect(otherRecall.querySelector('svg.animate-spin')).toBeNull();

    rerender(
      <CounterKanbanBoard
        {...props}
        isBusy
        pendingAction={{ type: 'serve', ticketId: 't-call-1' }}
      />
    );
    const serveBtn = within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
      name: 'Đang tiếp nhận…',
    });
    expect(serveBtn).toBeDisabled();
    expect(serveBtn).toHaveAttribute('aria-busy', 'true');
    expect(serveBtn.querySelector('svg.animate-spin')).not.toBeNull();

    rerender(
      <CounterKanbanBoard
        {...props}
        isBusy
        pendingAction={{ type: 'no-show', ticketId: 't-call-1' }}
      />
    );
    const noShowBtn = within(screen.getByTestId('calling-card-t-call-1')).getByRole('button', {
      name: 'Đang đánh dấu…',
    });
    expect(noShowBtn).toBeDisabled();
    expect(noShowBtn).toHaveAttribute('aria-busy', 'true');
    expect(noShowBtn.querySelector('svg.animate-spin')).not.toBeNull();

    rerender(
      <CounterKanbanBoard
        {...props}
        isBusy
        pendingAction={{ type: 'complete', ticketId: 't-serve-1' }}
      />
    );
    const completeBtn = within(screen.getByTestId('serving-card-t-serve-1')).getByRole('button', {
      name: 'Đang hoàn thành…',
    });
    expect(completeBtn).toBeDisabled();
    expect(completeBtn).toHaveAttribute('aria-busy', 'true');
    expect(completeBtn.querySelector('svg.animate-spin')).not.toBeNull();
  });

  it('renders a guided CALLING action footer that emphasizes Gọi lại while locked and Vắng mặt once unlocked', async () => {
    const user = userEvent.setup();
    const callingProgress = makeTicket({
      id: 't-call-progress',
      ticketCode: 'A014',
      status: 'CALLING',
      recallCount: 1,
      calledAt: '2026-12-20 09:58:45',
    });
    const { rerender } = render(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [callingProgress],
          highlightedCallingTicketId: 't-call-progress',
          serverNowMs: Date.UTC(2026, 11, 20, 10, 0, 0),
        })}
      />
    );

    const card = screen.getByTestId('calling-card-t-call-progress');
    expect(card).toHaveAttribute('data-highlighted', 'true');
    const footer = within(card).getByTestId('calling-action-footer-t-call-progress');
    expect(footer).toHaveAttribute('data-recommended-action', 'recall');
    expect(within(card).getByTestId('calling-no-show-badge-t-call-progress')).toHaveTextContent(
      'Chờ mở vắng mặt · 1/3 · 01:15'
    );
    expect(within(card).getByTestId('calling-guidance-t-call-progress')).toHaveTextContent(
      'Gọi lại thêm 2 lần hoặc chờ 01:45 để mở khóa Vắng mặt'
    );
    const recallButton = within(card).getByRole('button', { name: 'Gọi lại' });
    expect(recallButton).toHaveAttribute('data-recommended', 'true');
    expect(recallButton.className).toContain('border-nt-amber-ink');
    expect(recallButton.className).not.toContain('border-nt-amber-border');
    const noShowButton = within(card).getByRole('button', { name: 'Vắng mặt' });
    expect(noShowButton).toHaveAttribute('data-recommended', 'false');
    await user.hover(noShowButton);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Chưa đủ điều kiện vắng mặt. Gọi lại thêm 2 lần hoặc chờ 01:45 để mở khóa.'
    );

    rerender(
      <CounterKanbanBoard
        {...buildBoardProps({
          callingTickets: [callingProgress],
          serverNowMs: Date.UTC(2026, 11, 20, 10, 1, 45),
        })}
      />
    );

    const unlockedCard = screen.getByTestId('calling-card-t-call-progress');
    expect(
      within(unlockedCard).getByTestId('calling-action-footer-t-call-progress')
    ).toHaveAttribute('data-recommended-action', 'no-show');
    expect(
      within(unlockedCard).getByTestId('calling-no-show-badge-t-call-progress')
    ).toHaveTextContent('Mở khóa vắng mặt · 1/3 · 03:00');
    expect(within(unlockedCard).getByRole('button', { name: 'Gọi lại' })).toHaveAttribute(
      'data-recommended',
      'false'
    );
    expect(within(unlockedCard).getByRole('button', { name: 'Vắng mặt' })).toHaveAttribute(
      'data-recommended',
      'true'
    );
  });

  it('selects SERVING cards via dedicated non-nested sibling button with aria-pressed and displays the selection indicator', async () => {
    const user = userEvent.setup();
    const onSelectServingTicket = jest.fn();
    const onComplete = jest.fn();
    const secondServing = makeTicket({
      id: 't-serve-2',
      ticketCode: 'C-002',
      status: 'SERVING',
      counterStaffId: 'cs-1',
      counterStaffName: 'Lê Minh',
      providerName: 'Phòng 201',
    });

    const { rerender } = render(
      <CounterKanbanBoard
        {...buildBoardProps({
          servingTickets: [servingTicket, secondServing],
          selectedServingTicketId: 't-serve-1',
          onSelectServingTicket,
          onComplete,
        })}
      />
    );

    const firstCard = screen.getByTestId('serving-card-t-serve-1');
    const secondCard = screen.getByTestId('serving-card-t-serve-2');
    expect(firstCard).toHaveAttribute('data-selected', 'true');
    expect(firstCard).not.toHaveAttribute('tabindex');
    expect(within(firstCard).getByTestId('serving-selected-badge-t-serve-1')).toHaveTextContent(
      'Đang chọn · Alt+C'
    );
    expect(secondCard).toHaveAttribute('data-selected', 'false');
    expect(secondCard).not.toHaveAttribute('tabindex');
    expect(
      within(secondCard).queryByTestId('serving-selected-badge-t-serve-2')
    ).not.toBeInTheDocument();

    const firstSelectBtn = within(firstCard).getByRole('button', { name: 'Chọn phiếu C-001' });
    const firstCompleteBtn = within(firstCard).getByRole('button', { name: 'Hoàn thành' });
    const secondSelectBtn = within(secondCard).getByRole('button', { name: 'Chọn phiếu C-002' });
    const secondCompleteBtn = within(secondCard).getByRole('button', { name: 'Hoàn thành' });

    // Non-nested sibling buttons with accurate aria-pressed and conditional aria-keyshortcuts
    expect(firstSelectBtn.contains(firstCompleteBtn)).toBe(false);
    expect(firstCompleteBtn.contains(firstSelectBtn)).toBe(false);
    expect(firstSelectBtn).toHaveAttribute('aria-pressed', 'true');
    expect(firstCompleteBtn).toHaveAttribute('aria-keyshortcuts', 'Alt+C');
    expect(secondSelectBtn).toHaveAttribute('aria-pressed', 'false');
    expect(secondCompleteBtn).not.toHaveAttribute('aria-keyshortcuts');

    // Clicking selection button selects the card
    await user.click(secondSelectBtn);
    expect(onSelectServingTicket).toHaveBeenCalledWith('t-serve-2');

    // Keyboard Enter and Space on focused selection button select it
    secondSelectBtn.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelectServingTicket).toHaveBeenCalledTimes(3);

    // Clicking Hoàn thành does not trigger card selection
    onSelectServingTicket.mockClear();
    await user.click(secondCompleteBtn);
    expect(onComplete).toHaveBeenCalledWith(secondServing);
    expect(onSelectServingTicket).not.toHaveBeenCalled();

    // When shortcuts are disabled, badge omits Alt+C and aria-keyshortcuts is omitted
    rerender(
      <CounterKanbanBoard
        {...buildBoardProps({
          servingTickets: [servingTicket, secondServing],
          selectedServingTicketId: 't-serve-1',
          shortcutsEnabled: false,
        })}
      />
    );
    const updatedFirstCard = screen.getByTestId('serving-card-t-serve-1');
    expect(
      within(updatedFirstCard).getByTestId('serving-selected-badge-t-serve-1')
    ).toHaveTextContent('Đang chọn');
    expect(
      within(updatedFirstCard).getByRole('button', { name: 'Hoàn thành' })
    ).not.toHaveAttribute('aria-keyshortcuts');
  });

  it('resolves SERVING durations from indexed fullTickets and services with first-match-wins and null/zero fallbacks', () => {
    const servedAt = '2026-12-20 10:00:00';
    const serverNowMs = Date.UTC(2026, 11, 20, 10, 15, 0); // 15:00 elapsed

    const servingTickets = [
      makeTicket({
        id: 't-serve-dup',
        ticketCode: 'C-101',
        status: 'SERVING',
        serviceId: 'svc-1',
        servedAt,
      }),
      makeTicket({
        id: 't-serve-fallback',
        ticketCode: 'C-102',
        status: 'SERVING',
        serviceId: 'svc-dup',
        servedAt,
      }),
      makeTicket({
        id: 't-serve-null',
        ticketCode: 'C-103',
        status: 'SERVING',
        serviceId: 'svc-null',
        servedAt,
      }),
      makeTicket({
        id: 't-serve-zero',
        ticketCode: 'C-104',
        status: 'SERVING',
        serviceId: 'svc-zero',
        servedAt,
      }),
    ];

    const baseFullTicket: CounterTicket = {
      id: 't-base',
      ticketCode: 'C-000',
      sequenceNumber: 1,
      workDate: '2026-12-20',
      serviceId: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      serviceStandardDuration: 15,
      appointmentId: null,
      appointmentCode: null,
      receptionPointId: null,
      receptionPointName: null,
      counterStaffId: null,
      counterStaffName: null,
      counterLabel: null,
      providerId: null,
      providerName: null,
      recallCount: 0,
      version: 1,
      autoCompleted: false,
      actualDuration: null,
      customerType: 'WALK_IN',
      customerName: null,
      customerPhone: null,
      status: 'SERVING',
      currentServingNumber: null,
      queuePosition: null,
      peopleAheadCount: null,
      estimatedWaitMinutes: null,
      approachingTurnAlert: false,
      feedbackToken: null,
      feedbackExpiresAt: null,
      issuedAt: null,
      calledAt: null,
      servedAt,
      completedAt: null,
    };

    const fullTickets: CounterTicket[] = [
      // First match wins: 10m standard -> 15:00 elapsed hits 150% (auto_complete_imminent)
      { ...baseFullTicket, id: 't-serve-dup', serviceStandardDuration: 10 },
      { ...baseFullTicket, id: 't-serve-dup', serviceStandardDuration: 60 },
      // Zero ticket duration falls back to services catalog
      {
        ...baseFullTicket,
        id: 't-serve-fallback',
        serviceId: 'svc-dup',
        serviceStandardDuration: 0,
      },
      // Null ticket duration falls back to zero-duration service -> normal tone
      {
        ...baseFullTicket,
        id: 't-serve-zero',
        serviceId: 'svc-zero',
        serviceStandardDuration: null,
      },
    ];

    const baseService: CounterService = {
      id: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      standardDuration: 15,
      price: 150000,
      status: 'ACTIVE',
      createdAt: null,
      updatedAt: null,
    };

    const services: CounterService[] = [
      // First match wins: 15m standard -> 15:00 elapsed hits 100% (overtime)
      { ...baseService, id: 'svc-dup', standardDuration: 15 },
      { ...baseService, id: 'svc-dup', standardDuration: 45 },
      { ...baseService, id: 'svc-null', standardDuration: null },
      { ...baseService, id: 'svc-zero', standardDuration: 0 },
    ];

    render(
      <CounterKanbanBoard
        {...buildBoardProps({
          servingTickets,
          fullTickets,
          services,
          serverNowMs,
          autoCompletionEnabled: true,
        })}
      />
    );

    expect(screen.getByTestId('serving-timer-content-t-serve-dup')).toHaveAttribute(
      'data-tone',
      'auto_complete_imminent'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-fallback')).toHaveAttribute(
      'data-tone',
      'overtime'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-null')).toHaveAttribute(
      'data-tone',
      'normal'
    );
    expect(screen.getByTestId('serving-timer-content-t-serve-zero')).toHaveAttribute(
      'data-tone',
      'normal'
    );
  });

  it('shows Chuyển Điểm phục vụ recovery action only on blocked appointed WAITING and CALLING cards', async () => {
    const user = userEvent.setup();
    const onReassign = jest.fn();
    const onServe = jest.fn();

    const blockedWaiting = makeTicket({
      id: 't-wait-blocked',
      ticketCode: 'D-010',
      status: 'WAITING',
      customerType: 'APPOINTMENT',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      callEligible: false,
      callIneligibilityReason: 'Điểm phục vụ đặt hẹn đang bận',
    });
    const unblockedWaiting = makeTicket({
      id: 't-wait-ok',
      ticketCode: 'D-011',
      status: 'WAITING',
      customerType: 'APPOINTMENT',
      providerId: 'sp-minh',
      providerName: 'Bác sĩ Minh',
      callEligible: true,
    });
    const blockedCalling = makeTicket({
      id: 't-call-blocked',
      ticketCode: 'B-010',
      status: 'CALLING',
      customerType: 'APPOINTMENT',
      providerId: 'sp-lan',
      providerName: 'Bác sĩ Lan',
      counterStaffId: 'cs-1',
    });
    const walkInCalling = makeTicket({
      id: 't-call-walk',
      ticketCode: 'B-011',
      status: 'CALLING',
      customerType: 'WALK_IN',
      counterStaffId: 'cs-1',
    });

    render(
      <CounterKanbanBoard
        {...buildBoardProps({
          waitingTickets: [blockedWaiting, unblockedWaiting],
          callingTickets: [blockedCalling, walkInCalling],
          onReassign,
          onServe,
          reassignmentBlocksByTicketId: {
            't-wait-blocked': {
              isBlocked: true,
              reason: 'Điểm phục vụ đặt hẹn đang bận',
            },
            't-call-blocked': {
              isBlocked: true,
              reason: 'Điểm phục vụ đặt hẹn hiện đang bận hoặc không khả dụng.',
            },
          },
        })}
      />
    );

    const waitingCard = screen.getByTestId('waiting-card-t-wait-blocked');
    expect(waitingCard.className).toContain('cursor-not-allowed');
    expect(within(waitingCard).getByText('Đặt hẹn: Bác sĩ Lan')).toBeInTheDocument();
    const waitingReassignButton = within(waitingCard).getByRole('button', {
      name: 'Chuyển Điểm phục vụ',
    });
    await user.click(waitingReassignButton);
    expect(onReassign).toHaveBeenCalledWith(blockedWaiting);

    expect(
      within(screen.getByTestId('waiting-card-t-wait-ok')).queryByRole('button', {
        name: 'Chuyển Điểm phục vụ',
      })
    ).not.toBeInTheDocument();

    const callingCard = screen.getByTestId('calling-card-t-call-blocked');
    await user.click(within(callingCard).getByRole('button', { name: 'Chuyển Điểm phục vụ' }));
    expect(onReassign).toHaveBeenCalledWith(blockedCalling);

    await user.click(within(callingCard).getByRole('button', { name: 'Tiếp nhận phục vụ' }));
    expect(onServe).toHaveBeenCalledWith(blockedCalling);

    expect(
      within(screen.getByTestId('calling-card-t-call-walk')).queryByRole('button', {
        name: 'Chuyển Điểm phục vụ',
      })
    ).not.toBeInTheDocument();
  });
});
