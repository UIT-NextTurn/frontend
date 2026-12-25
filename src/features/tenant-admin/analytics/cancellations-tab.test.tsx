import { render, screen } from '@testing-library/react';

import type { CancellationNoShowAnalytics } from './analytics.schema';
import { CancellationsTab } from './cancellations-tab';

const baseAnalytics: CancellationNoShowAnalytics = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  staffId: null,
  totalTickets: 0,
  completedTickets: 0,
  noShowTickets: 0,
  noShowRate: 0,
  totalAppointments: 0,
  cancelledAppointments: 0,
  cancellationRate: 0,
  appointmentTickets: 0,
  walkInTickets: 0,
  appointmentShareRate: 0,
  walkInShareRate: 0,
  hourlyBreakdown: [],
  serviceBreakdown: [],
};

describe('CancellationsTab', () => {
  it('renders loading, empty, and error states cleanly', () => {
    const loading = render(
      <CancellationsTab analytics={undefined} isLoading errorMessage={null} />
    );
    expect(screen.getByRole('status')).toHaveTextContent('Đang tải dữ liệu hủy lịch và vắng mặt…');
    loading.unmount();

    const empty = render(
      <CancellationsTab analytics={undefined} isLoading={false} errorMessage={null} />
    );
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();

    render(
      <CancellationsTab
        analytics={undefined}
        isLoading={false}
        errorMessage="Không thể tải dữ liệu hủy lịch và vắng mặt."
      />
    );
    expect(screen.getByTestId('cancellations-error')).toHaveTextContent(
      'Không thể tải dữ liệu hủy lịch và vắng mặt.'
    );
  });

  it('clamps out-of-range or non-finite share percentages and renders empty service breakdown copy', () => {
    const { rerender } = render(
      <CancellationsTab
        analytics={{
          ...baseAnalytics,
          appointmentShareRate: 120,
          walkInShareRate: -10,
        }}
        isLoading={false}
        errorMessage={null}
      />
    );
    expect(screen.getByText('Không có dữ liệu phân tách theo dịch vụ.')).toBeInTheDocument();
    const bar = screen.getByTestId('appointment-share-bar');
    const segments = bar.children;
    expect(segments[0]).toHaveStyle({ width: '100%' });
    expect(segments[1]).toHaveStyle({ width: '0%' });

    rerender(
      <CancellationsTab
        analytics={{
          ...baseAnalytics,
          appointmentShareRate: Number.NaN,
          walkInShareRate: Number.NaN,
          serviceBreakdown: [
            {
              serviceId: null,
              serviceCode: null,
              serviceName: null,
              totalTickets: 0,
              completedTickets: 0,
              noShowTickets: 0,
              noShowRate: 0,
              totalAppointments: 0,
              cancelledAppointments: 0,
              cancellationRate: 0,
            },
          ],
        }}
        isLoading={false}
        errorMessage={null}
      />
    );
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);

    const breakdownRegion = screen.getByRole('region', {
      name: 'Bảng phân tách hủy lịch và vắng mặt theo dịch vụ',
    });
    expect(breakdownRegion).toHaveAttribute('tabindex', '0');
    expect(breakdownRegion).toHaveClass('focus-visible:outline-nt-focus-ring');
  });
});
