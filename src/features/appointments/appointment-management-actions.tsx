'use client';

import { CalendarClock, CalendarX2 } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import type { AppointmentPresentation, AppointmentPublic } from './appointment.schema';
import { CancelAppointmentSheet } from './cancel-appointment-sheet';
import { RescheduleSlotPicker } from './reschedule-slot-picker';

export interface AppointmentManagementActionsProps {
  tenantSlug: string;
  appointment: AppointmentPublic;
  presentation?: AppointmentPresentation;
  onAppointmentUpdated: (updated: AppointmentPublic, action: 'cancel' | 'reschedule') => void;
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

type ActiveSheet = 'none' | 'cancel' | 'reschedule';

/**
 * Widget-ready Cancel and Reschedule action controls for an Appointment.
 * Strictly gated on `appointment.canModify === true` with >=48px mobile touch
 * targets and zero web-only navigation chrome.
 */
export function AppointmentManagementActions({
  tenantSlug,
  appointment,
  presentation = 'web',
  onAppointmentUpdated,
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: AppointmentManagementActionsProps) {
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');

  if (!appointment.canModify) {
    return null;
  }

  return (
    <div data-presentation={presentation} className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={() => setActiveSheet('reschedule')}
          className="min-h-[48px] flex-1"
        >
          <CalendarClock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          Đổi lịch hẹn
        </Button>
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={() => setActiveSheet('cancel')}
          className="min-h-[48px] flex-1 border-nt-crimson-border text-nt-crimson-ink hover:bg-nt-crimson-wash"
        >
          <CalendarX2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          Hủy lịch hẹn
        </Button>
      </div>

      <CancelAppointmentSheet
        open={activeSheet === 'cancel'}
        tenantSlug={tenantSlug}
        appointment={appointment}
        presentation={presentation}
        onClose={() => setActiveSheet('none')}
        onCancelled={(updated) => {
          setActiveSheet('none');
          onAppointmentUpdated(updated, 'cancel');
        }}
        onSendDelegatedOtp={onSendDelegatedOtp}
        onVerifyDelegatedOtp={onVerifyDelegatedOtp}
      />

      <RescheduleSlotPicker
        open={activeSheet === 'reschedule'}
        tenantSlug={tenantSlug}
        appointment={appointment}
        presentation={presentation}
        onClose={() => setActiveSheet('none')}
        onRescheduled={(updated) => {
          setActiveSheet('none');
          onAppointmentUpdated(updated, 'reschedule');
        }}
        onSendDelegatedOtp={onSendDelegatedOtp}
        onVerifyDelegatedOtp={onVerifyDelegatedOtp}
      />
    </div>
  );
}
