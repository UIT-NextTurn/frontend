/**
 * Plain Vietnamese copy returned when Queue Ticket issuance cannot resolve a
 * Reception Point context (Ticket 05 / ISS-015 / TRK-05).
 */
export const MISSING_RECEPTION_POINT_MESSAGE =
  'Chưa xác định được điểm tiếp đón. Vui lòng quét mã tại quầy.';

export const APPOINTED_SP_STATUS_LABELS = {
  none: 'Tự động cân bằng',
  available: 'Điểm phục vụ khả dụng',
  busy: 'Điểm phục vụ đang bận',
  reserved: 'Điểm phục vụ đang được giữ chỗ',
  committed: 'Điểm phục vụ đang phục vụ lịch hẹn',
  unavailable: 'Điểm phục vụ không khả dụng',
  missing: 'Điểm phục vụ vắng mặt',
  unknown: 'Chưa rõ trạng thái Điểm phục vụ',
} as const;

export const REASSIGNMENT_COPY = {
  triggerLabel: 'Chuyển Điểm phục vụ',
  heading: 'Chuyển Điểm phục vụ theo đồng ý của khách',
  targetLabel: 'Điểm phục vụ thay thế hoặc Tự động cân bằng',
  targetPlaceholder: 'Chọn Điểm phục vụ thay thế',
  autoRouteOption: 'Tự động cân bằng (phân phối nhóm)',
  consentLabel: 'Khách hàng đã đồng ý chuyển Điểm phục vụ',
  consentRequiredError: 'Vui lòng xác nhận khách hàng đã đồng ý trước khi chuyển Điểm phục vụ.',
  selectionRequiredError: 'Vui lòng chọn Điểm phục vụ thay thế hoặc bật Tự động cân bằng.',
  reasonLabel: 'Lý do chuyển Điểm phục vụ (không bắt buộc)',
  reasonPlaceholder: 'Ví dụ: Điểm phục vụ đã đặt đang bận, khách đồng ý chuyển sang phòng khác.',
  confirmLabel: 'Xác nhận chuyển Điểm phục vụ',
  submittingLabel: 'Đang chuyển...',
  cancelLabel: 'Đóng',
  noAlternativesHint:
    'Hiện không có Điểm phục vụ thay thế khả dụng. Bạn có thể chọn Tự động cân bằng.',
} as const;

export const IMMEDIATE_INTAKE_COPY = {
  triggerLabel: 'Tiếp nhận ngay',
  submittingLabel: 'Đang tiếp nhận...',
  successTitle: 'Đã tiếp nhận ngay vào phục vụ',
  loadingReason: 'Đang kiểm tra trạng thái Điểm phục vụ...',
  unavailableReason: 'Hiện không có Điểm phục vụ khả dụng để tiếp nhận ngay.',
  appointedUnavailableReason:
    'Điểm phục vụ đã đặt hiện không khả dụng. Vui lòng check-in vào hàng đợi hoặc chuyển Điểm phục vụ trước.',
} as const;

export const COUNTER_INTAKE_CONFLICT_FALLBACK =
  'Trạng thái Điểm phục vụ vừa thay đổi ở quầy khác. Đã làm mới dữ liệu mới nhất, vui lòng kiểm tra và thử lại.';
