import {
  EMPTY_FEEDBACK_DRAFT,
  FEEDBACK_COMMENT_MAX_LENGTH,
  feedbackFormSchema,
  feedbackSubmitRequestSchema,
  toFeedbackSubmitRequest,
} from './feedback.schema';

describe('feedback schemas', () => {
  it('parses a full feedback form payload', () => {
    const parsed = feedbackFormSchema.parse({
      feedbackToken: 'token',
      ticketCode: 'A-042',
      serviceName: 'Khám tổng quát',
      providerName: 'Bác sĩ Lan',
      availableCriteriaTags: ['Thái độ phục vụ', 'Thời gian chờ'],
    });

    expect(parsed.ticketCode).toBe('A-042');
    expect(parsed.availableCriteriaTags).toEqual(['Thái độ phục vụ', 'Thời gian chờ']);
  });

  it('defaults missing criteria tags to an empty list', () => {
    const parsed = feedbackFormSchema.parse({ ticketCode: 'A-001' });
    expect(parsed.availableCriteriaTags).toEqual([]);
  });

  it('rejects a form payload without a ticket code', () => {
    expect(feedbackFormSchema.safeParse({ ticketCode: '' }).success).toBe(false);
  });

  it.each([0, 6, 3.5])('rejects the out-of-range rating %p', (ratingScore) => {
    expect(feedbackSubmitRequestSchema.safeParse({ ratingScore }).success).toBe(false);
  });

  it('rejects a comment longer than the backend limit', () => {
    const result = feedbackSubmitRequestSchema.safeParse({
      ratingScore: 5,
      comment: 'a'.repeat(FEEDBACK_COMMENT_MAX_LENGTH + 1),
    });
    expect(result.success).toBe(false);
  });

  it('accepts a rating at the comment limit', () => {
    const result = feedbackSubmitRequestSchema.safeParse({
      ratingScore: 1,
      comment: 'a'.repeat(FEEDBACK_COMMENT_MAX_LENGTH),
      criteriaRatings: { 'Thời gian chờ': 1 },
    });
    expect(result.success).toBe(true);
  });
});

describe('toFeedbackSubmitRequest', () => {
  it('returns null until a rating is selected', () => {
    expect(toFeedbackSubmitRequest(EMPTY_FEEDBACK_DRAFT)).toBeNull();
  });

  it('maps selected tags to the overall rating and trims the comment', () => {
    expect(
      toFeedbackSubmitRequest({
        ratingScore: 4,
        criteriaTags: ['Thái độ phục vụ', 'Không gian cơ sở'],
        comment: '  Rất tốt  ',
      })
    ).toEqual({
      ratingScore: 4,
      criteriaRatings: { 'Thái độ phục vụ': 4, 'Không gian cơ sở': 4 },
      comment: 'Rất tốt',
    });
  });

  it('omits empty tags and comments', () => {
    expect(toFeedbackSubmitRequest({ ratingScore: 5, criteriaTags: [], comment: '   ' })).toEqual({
      ratingScore: 5,
    });
  });
});
