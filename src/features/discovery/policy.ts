import type { BookingPolicySettings } from './discovery.schemas';

/**
 * Renders the booking policy summary shown above the Service list. Values are
 * rendered verbatim, including zero, so the banner never implies a rule the
 * Tenant did not configure.
 */
export function formatBookingPolicy(settings: BookingPolicySettings): string {
  return (
    `Đặt trước tối thiểu ${settings.minLeadTimeHours} giờ, ` +
    `tối đa ${settings.maxAdvanceBookingDays} ngày. ` +
    `Hủy hoặc đổi lịch trước ${settings.cancellationDeadlineHours} giờ.`
  );
}
