import { formatBookingPolicy } from './policy';

describe('formatBookingPolicy', () => {
  it('renders the lead time, advance window, and cancellation deadline', () => {
    expect(
      formatBookingPolicy({
        minLeadTimeHours: 2,
        maxAdvanceBookingDays: 30,
        cancellationDeadlineHours: 12,
      })
    ).toBe('Đặt trước tối thiểu 2 giờ, tối đa 30 ngày. Hủy hoặc đổi lịch trước 12 giờ.');
  });

  it('keeps zero-hour values explicit instead of inventing a policy', () => {
    expect(
      formatBookingPolicy({
        minLeadTimeHours: 0,
        maxAdvanceBookingDays: 0,
        cancellationDeadlineHours: 0,
      })
    ).toBe('Đặt trước tối thiểu 0 giờ, tối đa 0 ngày. Hủy hoặc đổi lịch trước 0 giờ.');
  });
});
