import {
  FEEDBACK_DOMAIN_ERROR_MESSAGES,
  FEEDBACK_RATING_SCORES,
  feedbackResponseSchema,
  feedbackSummaryResponseSchema,
} from './feedback.schema';

describe('feedback schemas', () => {
  it('exposes the strictly constrained 1..5 rating scores', () => {
    expect(FEEDBACK_RATING_SCORES).toEqual([1, 2, 3, 4, 5]);
  });

  it('parses a FeedbackResponse and defaults optional collections and flags', () => {
    const parsed = feedbackResponseSchema.parse({
      id: 'fb-1',
      ticketId: 'tk-1',
      ticketCode: 'A-001',
      customerName: 'Nguyễn Văn Bình',
      customerPhone: '0901234567',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      providerId: 'staff-1',
      providerName: 'Bác sĩ Lan',
      ratingScore: 2,
      criteriaRatings: null,
      comment: '<b>Chờ lâu</b>',
      negativeFlag: true,
      createdAt: '2026-12-05T07:33:16.224845962',
    });

    expect(parsed.criteriaRatings).toEqual({});
    expect(parsed.negativeFlag).toBe(true);
    expect(parsed.ratingScore).toBe(2);
  });

  it('defaults negativeFlag to false when omitted and rejects out-of-range ratings', () => {
    const parsed = feedbackResponseSchema.parse({
      id: 'fb-1',
      ratingScore: 5,
      criteriaRatings: { 'Thời gian chờ': 4 },
    });
    expect(parsed.negativeFlag).toBe(false);
    expect(parsed.criteriaRatings).toEqual({ 'Thời gian chờ': 4 });

    expect(feedbackResponseSchema.safeParse({ id: 'fb-1', ratingScore: 6 }).success).toBe(false);
    expect(feedbackResponseSchema.safeParse({ id: 'fb-1', ratingScore: 0 }).success).toBe(false);
    expect(feedbackResponseSchema.safeParse({ id: '', ratingScore: 4 }).success).toBe(false);
  });

  it('parses FeedbackSummaryResponse and defaults a missing ratingDistribution', () => {
    expect(
      feedbackSummaryResponseSchema.parse({
        totalFeedbacks: 9,
        averageRating: 4.4,
        csatPercentage: 77.8,
        negativeCount: 1,
        ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
      })
    ).toEqual({
      totalFeedbacks: 9,
      averageRating: 4.4,
      csatPercentage: 77.8,
      negativeCount: 1,
      ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
    });

    expect(
      feedbackSummaryResponseSchema.parse({
        totalFeedbacks: 0,
        averageRating: 0,
        csatPercentage: 0,
        negativeCount: 0,
        ratingDistribution: null,
      }).ratingDistribution
    ).toEqual({});

    expect(feedbackSummaryResponseSchema.safeParse({ totalFeedbacks: 1 }).success).toBe(false);
  });

  it('maps feedback domain errors to Vietnamese copy without exposing raw codes', () => {
    const messages = Object.values(FEEDBACK_DOMAIN_ERROR_MESSAGES).map((map) => map());
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      expect(message).not.toMatch(/FEEDBACK_\d+/);
      expect(message).not.toMatch(/Phản hồi/i);
    }
  });
});
