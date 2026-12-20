import { z } from 'zod';

export const DASHBOARD_PRESETS = [
  'TODAY',
  'LAST_7_DAYS',
  'THIS_MONTH',
  'LAST_30_DAYS',
  'CUSTOM',
] as const;
export type DashboardPreset = (typeof DASHBOARD_PRESETS)[number];

export const NO_SHOW_SEVERITIES = ['GREEN', 'YELLOW', 'RED'] as const;
export type NoShowSeverity = (typeof NO_SHOW_SEVERITIES)[number];

export const DASHBOARD_SSE_EVENT_TYPES = [
  'INITIAL_SNAPSHOT',
  'TICKET_ISSUED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_NO_SHOW',
  'APPOINTMENT_CANCELLED',
  'FEEDBACK_SUBMITTED',
] as const;
export type DashboardSseEventType = (typeof DASHBOARD_SSE_EVENT_TYPES)[number];

export const ANALYTICS_DATE_RANGE_ERROR_CODE = 'DASH_001' as const;
export const ANALYTICS_INVALID_DATE_RANGE_MESSAGE =
  'Khoảng ngày không hợp lệ. Vui lòng chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.';

/**
 * Vietnamese recovery copy for Tenant Dashboard and analytics domain errors.
 * Reused by the overview, service-performance, and upcoming analytics BFF routes.
 */
export const DASHBOARD_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  DASH_001: () => ANALYTICS_INVALID_DATE_RANGE_MESSAGE,
  DASH_003: () => 'Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.',
};

export const tenantDashboardOverviewSchema = z.object({
  workDate: z.string().min(1),
  generatedAt: z.string().min(1),
  totalTickets: z.number(),
  appointmentTickets: z.number(),
  walkInTickets: z.number(),
  completedTickets: z.number(),
  waitingTickets: z.number(),
  servingTickets: z.number(),
  noShowTickets: z.number(),
  totalAppointments: z.number(),
  cancelledAppointments: z.number(),
  noShowRate: z.number(),
  cancellationRate: z.number(),
  noShowSeverity: z.enum(NO_SHOW_SEVERITIES),
  avgServeMinutes: z.number(),
  avgCsatRating: z.number(),
  totalFeedbacksToday: z.number(),
});

export type TenantDashboardOverview = z.infer<typeof tenantDashboardOverviewSchema>;

export const counterOvertimeAlertSchema = z.object({
  counterKey: z.string().nullable().optional(),
  counterLabel: z.string().nullable().optional(),
  providerId: z.string().nullable().optional(),
  providerName: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  consecutiveOvertimeCount: z.number(),
  standardDurationMinutes: z.number(),
  thresholdMinutes: z.number(),
  lastTicketCode: z.string().nullable().optional(),
  lastActualMinutes: z.number(),
  severity: z.string().nullable().optional(),
});

export type CounterOvertimeAlert = z.infer<typeof counterOvertimeAlertSchema>;

export const hourlyServeTrendPointSchema = z.object({
  hourSlot: z.number(),
  completedCount: z.number(),
  avgServeMinutes: z.number(),
  avgWaitMinutes: z.number(),
});

export type HourlyServeTrendPoint = z.infer<typeof hourlyServeTrendPointSchema>;

export const serviceVarianceRowSchema = z.object({
  serviceId: z.string().nullable().optional(),
  serviceCode: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  standardDurationMinutes: z.number(),
  actualAvgServeMinutes: z.number(),
  varianceMinutes: z.number(),
  servedCount: z.number(),
  overtimeCount: z.number(),
  overtimeRate: z.number(),
});

export type ServiceVarianceRow = z.infer<typeof serviceVarianceRowSchema>;

export const staffLeaderboardRowSchema = z.object({
  staffId: z.string().nullable().optional(),
  staffCode: z.string().nullable().optional(),
  staffName: z.string().nullable().optional(),
  servedCount: z.number(),
  avgServeMinutes: z.number(),
  overtimeCount: z.number(),
  totalFeedbackCount: z.number(),
  positiveFeedbackCount: z.number(),
  positiveFeedbackRate: z.number().nullable().optional(),
});

export type StaffLeaderboardRow = z.infer<typeof staffLeaderboardRowSchema>;

export const servicePerformanceAnalyticsSchema = z.object({
  fromDate: z.string().nullable().optional(),
  toDate: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  staffId: z.string().nullable().optional(),
  totalCompletedServed: z.number(),
  overallAvgServeMinutes: z.number(),
  hourlyServeTrend: z
    .array(hourlyServeTrendPointSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
  serviceVariances: z
    .array(serviceVarianceRowSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
  staffLeaderboard: z
    .array(staffLeaderboardRowSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
  counterOvertimeAlerts: z
    .array(counterOvertimeAlertSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
});

export type ServicePerformanceAnalytics = z.infer<typeof servicePerformanceAnalyticsSchema>;

export const dashboardSseEventSchema = z.object({
  eventType: z.string().min(1),
  reason: z.string().nullable().optional(),
  scope: z.string().nullable().optional(),
  tenantCode: z.string().nullable().optional(),
  occurredAt: z.string().nullable().optional(),
  tenantOverview: tenantDashboardOverviewSchema.nullable().optional(),
  platformOverview: z.unknown().optional(),
});

export type DashboardSseEvent = z.infer<typeof dashboardSseEventSchema>;
