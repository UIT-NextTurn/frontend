import { render, screen } from '@testing-library/react';

import { CustomerPageHeader } from './customer-page-header';
import { CustomerWebShellContext } from './customer-web-shell-context';

describe('CustomerPageHeader', () => {
  it('renders tenantName eyebrow, title, meta, and description when outside CustomerWebShell', () => {
    render(
      <CustomerPageHeader
        tenantName="Phòng khám Alpha"
        title="Chọn dịch vụ đặt hẹn"
        meta={<p>Sảnh chính - Tầng 1</p>}
        description="Chọn dịch vụ để xem khung giờ trống."
      />
    );

    expect(screen.getByText('Phòng khám Alpha')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
    ).toBeInTheDocument();
    expect(screen.getByText('Sảnh chính - Tầng 1')).toBeInTheDocument();
    expect(screen.getByText('Chọn dịch vụ để xem khung giờ trống.')).toBeInTheDocument();
  });

  it('suppresses tenantName eyebrow when inside CustomerWebShell while keeping title and description', () => {
    render(
      <CustomerWebShellContext.Provider value={{ isInsideShell: true }}>
        <CustomerPageHeader
          tenantName="Phòng khám Alpha"
          title="Đặt lịch hẹn"
          description="Chọn dịch vụ và khung giờ."
        />
      </CustomerWebShellContext.Provider>
    );

    expect(screen.queryByText('Phòng khám Alpha')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Đặt lịch hẹn' })).toBeInTheDocument();
    expect(screen.getByText('Chọn dịch vụ và khung giờ.')).toBeInTheDocument();
  });
});
