import { z } from 'zod';

export const FEEDBACK_RATING_SCORES = [1, 2, 3, 4, 5] as const;
export type FeedbackRatingScore = (typeof FEEDBACK_RATING_SCORES)[number];

export const feedbackResponseSchema = z.object({
  id: z.string().min(1),
  ticketId: z.string().nullable().optional(),
  ticketCode: z.string().nullable().optional(),
  customerName: z.string().nullable().optional(),
  customerPhone: z.string().nullable().optional(),
  serviceId: z.string().nullable().optional(),
  serviceName: z.string().nullable().optional(),
  providerId: z.string().nullable().optional(),
  providerName: z.string().nullable().optional(),
  ratingScore: z.number().int().min(1).max(5),
  criteriaRatings: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .transform((value) => value ?? {}),
  comment: z.string().nullable().optional(),
  negativeFlag: z.boolean().optional().default(false),
  createdAt: z.string().nullable().optional(),
});

export type FeedbackItem = z.infer<typeof feedbackResponseSchema>;

export const feedbackSummaryResponseSchema = z.object({
  totalFeedbacks: z.number(),
  averageRating: z.number(),
  csatPercentage: z.number(),
  negativeCount: z.number(),
  ratingDistribution: z
    .record(z.string(), z.number())
    .nullable()
    .optional()
    .transform((value) => value ?? {}),
});

export type FeedbackSummaryResponse = z.infer<typeof feedbackSummaryResponseSchema>;

/**
 * Vietnamese recovery copy for tenant feedback domain errors. Raw backend
 * codes are logged only and never rendered into user-facing messages.
 */
export const FEEDBACK_DOMAIN_ERROR_MESSAGES: Record<string, (rawMessage?: string) => string> = {
  FEEDBACK_001: () => 'Không tìm thấy thông tin đánh giá trải nghiệm yêu cầu.',
  FEEDBACK_002: () => 'Liên kết đánh giá trải nghiệm đã hết hạn.',
  FEEDBACK_003: () => 'Đánh giá trải nghiệm này đã được gửi trước đó.',
  FEEDBACK_004: () => 'Mức sao đánh giá không hợp lệ. Vui lòng chọn từ 1 đến 5 sao.',
  FEEDBACK_005: () => 'Chỉ có thể đánh giá trải nghiệm sau khi phiếu phục vụ đã hoàn tất.',
};
