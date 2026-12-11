import {
  feedbackErrorCopy,
  feedbackErrorMessage,
  resolveFeedbackErrorState,
} from './feedback-errors';

const RAW_CODE_PATTERN = /\b[A-Z]+_\d{3}\b/;

describe('resolveFeedbackErrorState', () => {
  it.each([
    ['FEEDBACK_001', 404, 'invalid-link'],
    ['FEEDBACK_002', 410, 'expired'],
    ['FEEDBACK_003', 409, 'already-submitted'],
    ['FEEDBACK_004', 400, 'invalid-input'],
    ['FEEDBACK_005', 409, 'incomplete-service'],
  ])('maps %s to %s', (errorCode, status, expected) => {
    expect(resolveFeedbackErrorState(errorCode, status)).toBe(expected);
  });

  it('falls back to the HTTP status for unknown codes', () => {
    expect(resolveFeedbackErrorState('TICKET_001', 410)).toBe('expired');
    expect(resolveFeedbackErrorState(undefined, 409)).toBe('incomplete-service');
    expect(resolveFeedbackErrorState(undefined, 404)).toBe('invalid-link');
  });

  it('degrades unknown failures to the retryable unavailable state', () => {
    expect(resolveFeedbackErrorState(undefined, 500)).toBe('unavailable');
    expect(resolveFeedbackErrorState('SYS_001', 503)).toBe('unavailable');
  });
});

describe('feedback error copy', () => {
  it('never exposes a raw backend error code in any card', () => {
    for (const copy of Object.values(feedbackErrorCopy)) {
      expect(copy.title).not.toMatch(RAW_CODE_PATTERN);
      expect(copy.description).not.toMatch(RAW_CODE_PATTERN);
    }
  });

  it('only marks the unavailable state as retryable', () => {
    expect(feedbackErrorCopy.unavailable.retryable).toBe(true);
    expect(feedbackErrorCopy.expired.retryable).toBe(false);
    expect(feedbackErrorCopy['already-submitted'].retryable).toBe(false);
    expect(feedbackErrorCopy['incomplete-service'].retryable).toBe(false);
  });

  it('returns the state description as the BFF message', () => {
    expect(feedbackErrorMessage('FEEDBACK_002', 410)).toBe(feedbackErrorCopy.expired.description);
  });
});
