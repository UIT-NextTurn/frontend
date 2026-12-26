import { z } from 'zod';

/** Maximum comment length accepted by the backend feedback endpoint. */
export const FEEDBACK_COMMENT_MAX_LENGTH = 500;

/** Lowest and highest CSAT star scores supported by the backend. */
export const FEEDBACK_RATING_MIN = 1;
export const FEEDBACK_RATING_MAX = 5;

/**
 * Service context returned by `GET /api/v1/public/feedback/{token}` when the
 * one-time feedback link is still valid.
 */
export const feedbackFormSchema = z.object({
  feedbackToken: z.string().optional(),
  ticketId: z.string().optional(),
  ticketCode: z.string().min(1),
  serviceId: z.string().nullish(),
  serviceName: z.string().nullish(),
  providerId: z.string().nullish(),
  providerName: z.string().nullish(),
  customerName: z.string().nullish(),
  completedAt: z.string().nullish(),
  expiresAt: z.string().nullish(),
  availableCriteriaTags: z.array(z.string()).default([]),
});

export type FeedbackForm = z.infer<typeof feedbackFormSchema>;

/**
 * Request payload forwarded to `POST /api/v1/public/feedback/{token}`.
 * Criteria ratings stay loosely typed because the backend accepts arbitrary
 * per-tag values; the rating and comment are the strictly validated fields.
 */
export const feedbackSubmitRequestSchema = z.object({
  ratingScore: z.number().int().min(FEEDBACK_RATING_MIN).max(FEEDBACK_RATING_MAX),
  criteriaRatings: z.record(z.string(), z.unknown()).optional(),
  comment: z.string().max(FEEDBACK_COMMENT_MAX_LENGTH).optional(),
});

export type FeedbackSubmitRequest = z.infer<typeof feedbackSubmitRequestSchema>;

/** Editable Customer Feedback state held by the feedback form. */
export interface FeedbackDraft {
  ratingScore: number | null;
  criteriaTags: string[];
  comment: string;
}

export const EMPTY_FEEDBACK_DRAFT: FeedbackDraft = {
  ratingScore: null,
  criteriaTags: [],
  comment: '',
};

/**
 * Builds the backend submission payload from the current draft. Selected
 * criteria chips inherit the overall star score because the UI exposes them as
 * suggested tags rather than per-tag ratings.
 */
export function toFeedbackSubmitRequest(draft: FeedbackDraft): FeedbackSubmitRequest | null {
  if (draft.ratingScore === null) {
    return null;
  }

  const criteriaRatings = Object.fromEntries(
    draft.criteriaTags.map((tag) => [tag, draft.ratingScore])
  );
  const trimmedComment = draft.comment.trim();

  return {
    ratingScore: draft.ratingScore,
    ...(draft.criteriaTags.length > 0 ? { criteriaRatings } : {}),
    ...(trimmedComment.length > 0 ? { comment: trimmedComment } : {}),
  };
}

export const feedbackDraftFormSchema = z.object({
  ratingScore: z
    .number()
    .int()
    .min(FEEDBACK_RATING_MIN)
    .max(FEEDBACK_RATING_MAX)
    .nullable()
    .refine((value): value is number => value !== null, {
      message: 'Vui lòng chọn số sao hài lòng trước khi gửi đánh giá.',
    }),
  criteriaTags: z.array(z.string()),
  comment: z.string().max(FEEDBACK_COMMENT_MAX_LENGTH),
});

export type FeedbackDraftFormInput = z.input<typeof feedbackDraftFormSchema>;
export type FeedbackDraftFormOutput = z.output<typeof feedbackDraftFormSchema>;

const feedbackSuccessEnvelopeSchema = z.object({
  success: z.literal(true),
  data: feedbackFormSchema,
});

const feedbackErrorEnvelopeSchema = z.object({
  success: z.literal(false),
  errorCode: z.string().optional(),
  message: z.string().optional(),
});

export function parseFeedbackSuccessEnvelope(payload: unknown): FeedbackForm | null {
  const parsed = feedbackSuccessEnvelopeSchema.safeParse(payload);
  return parsed.success ? parsed.data.data : null;
}

export function parseFeedbackErrorCode(payload: unknown): string | undefined {
  const parsed = feedbackErrorEnvelopeSchema.safeParse(payload);
  return parsed.success ? parsed.data.errorCode : undefined;
}
