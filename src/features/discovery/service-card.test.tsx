import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { PublicService } from './discovery.schemas';
import { ServiceCard } from './service-card';

const service: PublicService = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Tư vấn trực tiếp',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE',
};

describe('ServiceCard', () => {
  it('renders the service name, duration, and formatted VND price', () => {
    render(<ServiceCard tenantSlug="pk-alpha" service={service} />);

    expect(screen.getByRole('heading', { name: 'Tư vấn trực tiếp' })).toBeInTheDocument();
    expect(screen.getByText('15 phút')).toBeInTheDocument();
    expect(screen.getByText('150.000 đ')).toBeInTheDocument();
  });

  it('links the primary action to the booking route with a 48px touch target', () => {
    render(<ServiceCard tenantSlug="pk-alpha" service={service} />);

    const action = screen.getByRole('link', { name: 'Đặt lịch hẹn cho Tư vấn trực tiếp' });

    expect(action).toHaveAttribute('href', '/pk-alpha/book?serviceId=svc-1');
    expect(action).toHaveTextContent('Đặt lịch hẹn');
    expect(action).toHaveClass('min-h-[48px]');
  });

  it('invokes the injected selection callback instead of routing when provided', async () => {
    const user = userEvent.setup();
    const onSelectService = jest.fn();

    render(
      <ServiceCard tenantSlug="pk-alpha" service={service} onSelectService={onSelectService} />
    );

    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đặt lịch hẹn cho Tư vấn trực tiếp' }));

    expect(onSelectService).toHaveBeenCalledWith(service);
  });

  it('renders a free service without a price amount', () => {
    render(<ServiceCard tenantSlug="pk-alpha" service={{ ...service, price: 0 }} />);

    expect(screen.getByText('Miễn phí')).toBeInTheDocument();
  });
});
