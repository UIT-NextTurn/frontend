import { render, screen } from '@testing-library/react';

import { DiscoveryUnavailable } from './discovery-unavailable';

describe('DiscoveryUnavailable', () => {
  it('renders the heading and recovery message', () => {
    render(<DiscoveryUnavailable message="Không tìm thấy cơ sở bạn truy cập." />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể mở trang đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Không tìm thấy cơ sở bạn truy cập.');
  });

  it('does not render discovery controls when the tenant cannot be resolved', () => {
    render(<DiscoveryUnavailable message="Cơ sở hiện chưa sẵn sàng hoạt động." />);

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
