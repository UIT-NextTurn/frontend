import { render, screen } from '@testing-library/react';

import { BookingPolicyBanner } from './booking-policy-banner';

describe('BookingPolicyBanner', () => {
  it('renders the formatted policy values', () => {
    render(
      <BookingPolicyBanner
        settings={{ minLeadTimeHours: 2, maxAdvanceBookingDays: 30, cancellationDeadlineHours: 12 }}
      />
    );

    const banner = screen.getByRole('region', { name: 'Chính sách đặt hẹn' });
    expect(banner).toHaveTextContent(
      'Đặt trước tối thiểu 2 giờ, tối đa 30 ngày. Hủy hoặc đổi lịch trước 12 giờ.'
    );
  });

  it('marks the banner as a labeled region for assistive technology', () => {
    render(
      <BookingPolicyBanner
        settings={{ minLeadTimeHours: 4, maxAdvanceBookingDays: 14, cancellationDeadlineHours: 6 }}
      />
    );

    expect(screen.getByRole('region', { name: 'Chính sách đặt hẹn' })).toBeInTheDocument();
  });
});
