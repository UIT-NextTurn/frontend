import { z } from 'zod';

export const publicServiceSchema = z.object({
  id: z.string().min(1),
  serviceCode: z.string().min(1),
  serviceName: z.string().min(1),
  standardDuration: z.number().int().positive(),
  price: z.number().nonnegative(),
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

export type PublicService = z.infer<typeof publicServiceSchema>;

export const bookingPolicySettingsSchema = z.object({
  minLeadTimeHours: z.number().int().nonnegative(),
  maxAdvanceBookingDays: z.number().int().nonnegative(),
  cancellationDeadlineHours: z.number().int().nonnegative(),
});

export type BookingPolicySettings = z.infer<typeof bookingPolicySettingsSchema>;

export const publicServiceListEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.array(publicServiceSchema),
});

export const bookingPolicyEnvelopeSchema = z.object({
  success: z.literal(true),
  data: bookingPolicySettingsSchema,
});

export const discoveryErrorEnvelopeSchema = z.object({
  success: z.literal(false),
  errorCode: z.string().optional(),
  message: z.string().optional(),
});
