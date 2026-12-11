import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { AppointmentPublic } from './appointment.schema';
import { AppointmentManagementActions } from './appointment-management-actions';

jest.mock('./cancel-appointment-sheet', () => ({
  CancelAppointmentSheet: ({
    open,
    onCancelled,
    appointment,
  }: {
    open: boolean;
    appointment: AppointmentPublic;
    onCancelled: (updated: AppointmentPublic) => void;
  }) =>
    open ? (
      <div data-testid="cancel-sheet-stub">
        <button
          type="button"
          onClick={() => onCancelled({ ...appointment, status: 'CANCELLED', canModify: false })}
        >
          Complete cancel
        </button>
      </div>
    ) : null,
}));

jest.mock('./reschedule-slot-picker', () => ({
  RescheduleSlotPicker: ({
    open,
    onRescheduled,
    appointment,
  }: {
    open: boolean;
    appointment: AppointmentPublic;
    onRescheduled: (updated: AppointmentPublic) => void;
  }) =>
    open ? (
      <div data-testid="reschedule-sheet-stub">
        <button
          type="button"
          onClick={() => onRescheduled({ ...appointment, workDate: '2099-02-01' })}
        >
          Complete reschedule
        </button>
      </div>
    ) : null,
}));

function buildAppointment(overrides: Partial<AppointmentPublic> = {}): AppointmentPublic {
  return {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2099-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
    ...overrides,
  };
}

describe('AppointmentManagementActions', () => {
  it('renders nothing when canModify is false and opens cancel/reschedule sheets when true', async () => {
    const user = userEvent.setup();
    const onUpdated = jest.fn();
    const { rerender } = render(
      <AppointmentManagementActions
        tenantSlug="pk-alpha"
        appointment={buildAppointment({ canModify: false })}
        onAppointmentUpdated={onUpdated}
      />
    );
    expect(screen.queryByRole('button', { name: 'Đổi lịch hẹn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy lịch hẹn' })).not.toBeInTheDocument();

    rerender(
      <AppointmentManagementActions
        tenantSlug="pk-alpha"
        appointment={buildAppointment({ canModify: true })}
        presentation="widget"
        onAppointmentUpdated={onUpdated}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Đổi lịch hẹn' }));
    expect(screen.getByTestId('reschedule-sheet-stub')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Complete reschedule' }));
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ workDate: '2099-02-01' }),
      'reschedule'
    );

    await user.click(screen.getByRole('button', { name: 'Hủy lịch hẹn' }));
    expect(screen.getByTestId('cancel-sheet-stub')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Complete cancel' }));
    expect(onUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'CANCELLED', canModify: false }),
      'cancel'
    );
  });
});
