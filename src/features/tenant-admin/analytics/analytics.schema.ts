import { z } from 'zod';

export const ANALYTICS_TABS = ['cancellations', 'performance', 'feedback'] as const;
export type AnalyticsTab = (typeof ANALYTICS_TABS)[number];

export const ANALYTICS_EXPORT_FORMATS = ['CSV', 'XLSX'] as const;
export type AnalyticsExportFormat = (typeof ANALYTICS_EXPORT_FORMATS)[number];

export const hourlyTrafficPointSchema = z.object({
  hourSlot: z.number(),
  totalTickets: z.number(),
  completedTickets: z.number(),
  noShowTickets: z.number(),
  avgWaitMinutes: z.number(),
});

export type HourlyTrafficPoint = z.infer<typeof hourlyTrafficPointSchema>;

export const serviceOutcomeBreakdownSchema = z.object({
  serviceId: z.string().nullable().optional(),
  serviceCode: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  totalTickets: z.number(),
  completedTickets: z.number(),
  noShowTickets: z.number(),
  noShowRate: z.number(),
  totalAppointments: z.number(),
  cancelledAppointments: z.number(),
  cancellationRate: z.number(),
});

export type ServiceOutcomeBreakdown = z.infer<typeof serviceOutcomeBreakdownSchema>;

export const cancellationNoShowAnalyticsSchema = z.object({
  fromDate: z.string().nullable().optional(),
  toDate: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  staffId: z.string().nullable().optional(),
  totalTickets: z.number(),
  completedTickets: z.number(),
  noShowTickets: z.number(),
  noShowRate: z.number(),
  totalAppointments: z.number(),
  cancelledAppointments: z.number(),
  cancellationRate: z.number(),
  appointmentTickets: z.number(),
  walkInTickets: z.number(),
  appointmentShareRate: z.number(),
  walkInShareRate: z.number(),
  hourlyBreakdown: z
    .array(hourlyTrafficPointSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
  serviceBreakdown: z
    .array(serviceOutcomeBreakdownSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
});

export type CancellationNoShowAnalytics = z.infer<typeof cancellationNoShowAnalyticsSchema>;

export const csatTrendPointSchema = z.object({
  periodLabel: z.string(),
  periodStart: z.string(),
  totalFeedbacks: z.number(),
  averageRating: z.number(),
  csatPercentage: z.number(),
});

export type CsatTrendPoint = z.infer<typeof csatTrendPointSchema>;

export const feedbackTrendAnalyticsSchema = z.object({
  fromDate: z.string().nullable().optional(),
  toDate: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  providerId: z.string().nullable().optional(),
  totalFeedbacks: z.number(),
  averageRating: z.number(),
  csatPercentage: z.number(),
  negativeCount: z.number(),
  ratingDistribution: z
    .record(z.string(), z.number())
    .nullable()
    .optional()
    .transform((value) => value ?? {}),
  weeklyTrends: z
    .array(csatTrendPointSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
  monthlyTrends: z
    .array(csatTrendPointSchema)
    .nullable()
    .optional()
    .transform((value) => value ?? []),
});

export type FeedbackTrendAnalytics = z.infer<typeof feedbackTrendAnalyticsSchema>;
