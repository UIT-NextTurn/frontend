import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { CounterWalkInIntakePanel } from './counter-walk-in-intake-panel';
import type { CounterReceptionPoint } from './counter-intake.schema';
import type { CounterService } from './counter-snapshot.schema';

const POINT: CounterReceptionPoint = {
  id: 'rp-1',
  pointCode: 'LOBBY-01',
  pointName: 'Sảnh chính',
  locationLabel: 'Tầng 1',
  serviceId: null,
  serviceCode: null,
  serviceName: null,
  qrMode: 'DYNAMIC',
  rotationSeconds: 60,
  status: 'ACTIVE',
  createdAt: null,
  updatedAt: null,
};

const SERVICES: CounterService[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
];

describe('CounterWalkInIntakePanel accessibility', () => {
  it('associates the service selector with a programmatic label htmlFor and wires aria-describedby on errors', async () => {
    render(
      <CounterWalkInIntakePanel
        tenantSlug="pk-alpha"
        selectedPoint={POINT}
        scopedServiceId={null}
        activeServices={SERVICES}
        serviceId=""
        onServiceChange={jest.fn()}
        onIssued={jest.fn()}
        onSubmissionStart={jest.fn()}
        onReloadReceptionPoints={jest.fn()}
      />
    );

    const serviceSelect = screen.getByLabelText('Dịch vụ');
    expect(serviceSelect.tagName).toBe('SELECT');
    expect(serviceSelect).toHaveAttribute('aria-required', 'true');
    const labelEl = document.querySelector(`label[for="${serviceSelect.id}"]`);
    expect(labelEl).toBeInTheDocument();
    expect(labelEl).toHaveTextContent('Dịch vụ');

    const nameInput = screen.getByLabelText('Họ và tên (không bắt buộc)');
    expect(nameInput).toHaveAttribute('autocomplete', 'name');

    // Submit without selecting a service -> inline error linked via aria-describedby
    fireEvent.click(screen.getByRole('button', { name: 'Lấy số vãng lai' }));
    await waitFor(() => {
      expect(serviceSelect).toHaveAttribute('aria-invalid', 'true');
    });
    const describedBy = serviceSelect.getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)).toHaveTextContent('Vui lòng chọn dịch vụ.');

    const helpButton = screen.getByRole('button', { name: /Không có số điện thoại/ });
    expect(helpButton).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(helpButton);
    expect(helpButton).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(helpButton);
    expect(helpButton).toHaveAttribute('aria-expanded', 'false');
  });
});
