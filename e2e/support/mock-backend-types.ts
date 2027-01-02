import type { IncomingMessage, ServerResponse } from 'node:http';

export interface MockAppointmentRecord {
  id: string;
  appointmentCode: string;
  tenantCode: string;
  tenantName: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  slotId: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  requestedProviderId: string | null;
  requestedProviderCode?: string | null;
  requestedProviderName: string | null;
  qrToken: string;
  status: string;
  canModify: boolean;
  createdAt: string;
}

export interface MockServiceRecord {
  id: string;
  serviceCode: string;
  serviceName: string;
  standardDuration: number;
  price: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface MockSpecialistRecord {
  id: string;
  staffCode: string;
  fullName: string;
  /** Optional explicit list of `YYYY-MM-DD` dates this Service Point works; omitted means every date. */
  availableDates?: string[];
}

export interface MockCalendarSettings {
  minLeadTimeHours: number;
  maxAdvanceBookingDays: number;
  cancellationDeadlineHours: number;
  specialistSelectionMode?: 'NONE' | 'OPTIONAL';
  timeZone?: string;
}

export interface MockReceptionPointRecord {
  tenantCode: string;
  tenantName: string;
  receptionPointId: string;
  pointCode: string;
  pointName: string;
  locationLabel: string | null;
  qrMode: 'DYNAMIC' | 'STATIC';
  scopedService: MockServiceRecord | null;
  availableServices: MockServiceRecord[];
  supportsAppointmentCheckIn: boolean;
  supportsWalkIn: boolean;
  status: 'ACTIVE' | 'INACTIVE' | 'EXPIRED';
}

export interface MockPublicTicketRecord {
  id?: string;
  ticketCode: string;
  sequenceNumber: number;
  workDate: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  serviceStandardDuration: number;
  appointmentCode: string | null;
  receptionPointId: string;
  receptionPointName: string;
  counterLabel: string | null;
  recallCount: number;
  version: number;
  autoCompleted: boolean;
  actualDuration: number | null;
  customerType: 'APPOINTMENT' | 'WALK_IN';
  status: 'WAITING' | 'CALLING' | 'SERVING' | 'COMPLETED' | 'NO_SHOW';
  currentServingNumber: string | null;
  queuePosition: number | null;
  peopleAheadCount: number | null;
  estimatedWaitMinutes: number | null;
  approachingTurnAlert: boolean;
  feedbackToken: string | null;
  feedbackExpiresAt: string | null;
  issuedAt: string;
  calledAt: string | null;
  servedAt: string | null;
  completedAt: string | null;
  /** Sensitive PII intentionally present on mock backend payloads to verify BFF stripping. */
  customerName?: string;
  customerPhone?: string;
  providerId?: string;
  providerName?: string;
  counterStaffId?: string;
  counterStaffName?: string;
}

export interface MockLobbyTicketRecord {
  ticketCode: string;
  serviceName: string;
  counterLabel: string | null;
  status: 'WAITING' | 'CALLING' | 'SERVING' | 'COMPLETED' | 'NO_SHOW';
  recallCount: number;
  calledAt: string | null;
  servedAt: string | null;
  /** Sensitive PII intentionally present on mock backend payloads to verify BFF/UI stripping. */
  customerName?: string;
  customerPhone?: string;
  providerName?: string;
}

export interface MockLobbyDisplayRecord {
  tenantCode: string;
  workDate: string;
  callingTickets: MockLobbyTicketRecord[];
  servingTickets: MockLobbyTicketRecord[];
  generatedAt: string;
}

export interface MockFeedbackFailure {
  status: number;
  errorCode: string;
  message: string;
}

export interface MockWidgetDomainRecord {
  id: string;
  domainName: string;
  normalizedOrigin: string;
  createdAt: string;
}

export interface MockWidgetConfigRecord {
  tenantId: string;
  tenantCode: string;
  tenantName: string;
  widgetApiKey: string | null;
  widgetSecretKey: string | null;
  domains: MockWidgetDomainRecord[];
}

export interface MockBackendState {
  platformAdminOutage: boolean;
  tokenExchangeCalls: number;
  refreshCalls: number;
  logoutCalls: number;
  widgetSsoCalls: number;
  widgetSsoPayloads: Array<Record<string, unknown>>;
  widgetConfigs: Map<string, MockWidgetConfigRecord>;
  usedWidgetNonces: Set<string>;
  appointments: Map<string, MockAppointmentRecord>;
  appointmentSeq: number;
  services: MockServiceRecord[];
  calendarSettings: MockCalendarSettings;
  specialists: MockSpecialistRecord[];
  /** Optional map from `slotStart` (e.g. `09:00:00`) to `availableServicePointIds[]`. */
  slotServicePointMap: Record<string, string[]>;
  /** Optional `YYYY-MM-DD` dates forced to have no available Time Slots. */
  noSlotDates: Set<string>;
  /** Allow same-day slot queries (used by counter reschedule flows). */
  allowTodaySlots: boolean;
  otpSendCalls: Array<{ email: string; tenantCode: string }>;
  otpVerifyCalls: Array<{ email: string; otp: string; tenantCode: string }>;
  holdCalls: Array<{ slotId: string; tenantCode: string }>;
  releaseCalls: Array<{ slotId: string; tenantCode: string }>;
  createAppointmentCalls: Array<Record<string, unknown>>;
  appointmentLookupFailCodes: Set<string>;
  appointmentLookupCalls: Array<{ appointmentCode: string; customerPhone: string }>;
  feedbackForms: Map<string, Record<string, unknown>>;
  feedbackFailures: Map<string, MockFeedbackFailure>;
  feedbackSubmittedTokens: Set<string>;
  feedbackSubmitCalls: Array<{ token: string; body: Record<string, unknown> }>;
  receptionPointsByToken: Map<string, MockReceptionPointRecord>;
  expiredCheckInSubmitTokens: Set<string>;
  walkInDuplicatePhones: Map<string, string>;
  walkInCheckInCalls: Array<Record<string, unknown>>;
  appointmentCheckInCalls: Array<Record<string, unknown>>;
  appointmentCheckInFailure: {
    status: number;
    errorCode: string;
    message: string;
    data?: Record<string, unknown>;
  } | null;
  tickets: Map<string, MockPublicTicketRecord>;
  ticketSeq: number;
  ticketRecoverByPhone: Map<string, string[]>;
  lobbyDisplay: MockLobbyDisplayRecord;
  ticketStreamReturn204: Set<string>;
  ticketStreamConnectCounts: Map<string, number>;
  ticketSnapshotFetchCounts: Map<string, number>;
  lobbyStreamConnectCount: number;
  tenantDashboardInitialEvent: Record<string, unknown> | null;
  tenantDashboardStreamConnectCount: number;
}

export interface MockSseController {
  handleLobbyStream: (response: ServerResponse, state: MockBackendState) => void;
  handleTenantDashboardStream: (response: ServerResponse, state: MockBackendState) => void;
  handlePublicTicketStream: (
    ticketCode: string,
    response: ServerResponse,
    state: MockBackendState
  ) => void;
  emitLobbyEvent: (
    eventName: string,
    display: MockLobbyDisplayRecord,
    state: MockBackendState
  ) => void;
  emitTenantDashboardEvent: (eventName: string, payload: Record<string, unknown>) => void;
  emitTicketEvent: (
    ticketCode: string,
    eventName: string,
    patch: Partial<MockPublicTicketRecord>,
    state: MockBackendState
  ) => void;
  closeTicketStreams: (ticketCode: string) => void;
  waitForLobbyClient: (timeoutMs?: number) => Promise<void>;
  waitForTenantDashboardClient: (timeoutMs?: number) => Promise<void>;
  waitForTicketClient: (ticketCode: string, timeoutMs?: number) => Promise<void>;
  getLobbyClientCount: () => number;
  getTenantDashboardClientCount: () => number;
  getTicketClientCount: (ticketCode: string) => number;
  closeAll: () => void;
}

export interface MockRouteContext {
  request: IncomingMessage;
  response: ServerResponse;
  requestUrl: URL;
  pathName: string;
  mockUrl: string;
  state: MockBackendState;
  sse: MockSseController;
  readJsonBody: (request: IncomingMessage) => Promise<Record<string, unknown>>;
  writeJson: (response: ServerResponse, status: number, payload: unknown) => void;
}

export type MockRouteHandler = (ctx: MockRouteContext) => Promise<boolean> | boolean;

export interface StartE2eServersOptions {
  /** Extension point for Wave 2 (Counter Staff, Tenant Admin, Platform Governance) route handlers. */
  extraRouteHandlers?: readonly MockRouteHandler[];
  /** Optional environment variable overrides forwarded to the spawned Next.js server process. */
  env?: Record<string, string>;
}

export interface E2eServerHandle {
  baseUrl: string;
  mockUrl: string;
  state: MockBackendState;
  sse: {
    emitLobbyEvent: (eventName: string, display: MockLobbyDisplayRecord) => void;
    emitTenantDashboardEvent: (eventName: string, payload: Record<string, unknown>) => void;
    emitTicketEvent: (
      ticketCode: string,
      eventName: string,
      patch: Partial<MockPublicTicketRecord>
    ) => void;
    closeTicketStreams: (ticketCode: string) => void;
    waitForLobbyClient: (timeoutMs?: number) => Promise<void>;
    waitForTenantDashboardClient: (timeoutMs?: number) => Promise<void>;
    waitForTicketClient: (ticketCode: string, timeoutMs?: number) => Promise<void>;
    getLobbyClientCount: () => number;
    getTenantDashboardClientCount: () => number;
    getTicketClientCount: (ticketCode: string) => number;
  };
  resetState: () => void;
  stop: () => Promise<void>;
}
