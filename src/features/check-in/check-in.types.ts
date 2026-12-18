import type { CheckInTab } from '@/features/check-in/check-in-draft';

export interface CheckInServiceOption {
  id: string;
  serviceCode: string | null;
  serviceName: string;
  standardDuration: number | null;
  price: number | null;
}

export interface ResolvedReceptionContext {
  tenantCode: string | null;
  tenantName: string | null;
  receptionPointId: string;
  pointCode: string | null;
  pointName: string;
  locationLabel: string | null;
  qrMode: 'DYNAMIC' | 'STATIC';
  scopedService: CheckInServiceOption | null;
  availableServices: CheckInServiceOption[];
  supportsAppointmentCheckIn: boolean;
  supportsWalkIn: boolean;
}

export type CheckInTerminalRecoveryKind =
  'missing_token' | 'expired_qr' | 'inactive_point' | 'invalid_qr' | 'network_error';

export interface CheckInFormState {
  activeTab: CheckInTab;
  serviceId: string;
  customerPhone: string;
  customerName: string;
  appointmentInput: string;
}
