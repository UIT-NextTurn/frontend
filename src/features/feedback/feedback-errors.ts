/**
 * User-facing feedback failure states. Backend error codes are mapped here and
 * never rendered directly; every state owns full Vietnamese card copy.
 */
export type FeedbackErrorState =
  | 'expired'
  | 'already-submitted'
  | 'incomplete-service'
  | 'invalid-link'
  | 'invalid-input'
  | 'unavailable';

const feedbackErrorStateByCode = new Map<string, FeedbackErrorState>([
  ['FEEDBACK_001', 'invalid-link'],
  ['FEEDBACK_002', 'expired'],
  ['FEEDBACK_003', 'already-submitted'],
  ['FEEDBACK_004', 'invalid-input'],
  ['FEEDBACK_005', 'incomplete-service'],
]);

/**
 * Resolves a backend error code (with an HTTP status fallback) into a card
 * state. Unknown failures degrade to the retryable `unavailable` state.
 */
export function resolveFeedbackErrorState(errorCode?: string, status?: number): FeedbackErrorState {
  const mappedState = errorCode !== undefined ? feedbackErrorStateByCode.get(errorCode) : undefined;
  if (mappedState) {
    return mappedState;
  }

  switch (status) {
    case 410:
      return 'expired';
    case 409:
      return 'incomplete-service';
    case 404:
      return 'invalid-link';
    default:
      return 'unavailable';
  }
}

export interface FeedbackErrorCopy {
  title: string;
  description: string;
  retryable: boolean;
}

export const feedbackErrorCopy: Record<FeedbackErrorState, FeedbackErrorCopy> = {
  expired: {
    title: 'Liên kết đánh giá đã hết hạn',
    description:
      'Liên kết đánh giá chỉ có hiệu lực trong 24 giờ sau khi lượt phục vụ hoàn tất. Vui lòng liên hệ cơ sở nếu bạn cần hỗ trợ thêm.',
    retryable: false,
  },
  'already-submitted': {
    title: 'Bạn đã gửi đánh giá cho lượt phục vụ này',
    description:
      'Cảm ơn bạn đã dành thời gian chia sẻ trải nghiệm. Mỗi lượt phục vụ chỉ nhận một đánh giá duy nhất.',
    retryable: false,
  },
  'incomplete-service': {
    title: 'Lượt phục vụ chưa hoàn tất',
    description:
      'Bạn chỉ có thể đánh giá sau khi lượt phục vụ đã hoàn tất. Vui lòng thử lại khi phiếu đã ở trạng thái hoàn thành.',
    retryable: false,
  },
  'invalid-link': {
    title: 'Không tìm thấy liên kết đánh giá',
    description:
      'Liên kết đánh giá không tồn tại hoặc không hợp lệ. Vui lòng kiểm tra lại đường dẫn trong email hoặc tin nhắn.',
    retryable: false,
  },
  'invalid-input': {
    title: 'Đánh giá chưa hợp lệ',
    description: 'Vui lòng chọn số sao hài lòng từ 1 đến 5 trước khi gửi đánh giá.',
    retryable: false,
  },
  unavailable: {
    title: 'Chưa thể tải đánh giá',
    description: 'Hệ thống đang gặp sự cố tạm thời. Vui lòng kiểm tra kết nối và thử lại.',
    retryable: true,
  },
};

/** Vietnamese message the BFF returns for a mapped feedback failure. */
export function feedbackErrorMessage(errorCode?: string, status?: number): string {
  const state = resolveFeedbackErrorState(errorCode, status);
  return feedbackErrorCopy[state].description;
}
