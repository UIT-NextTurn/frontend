import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  ServiceSwitcherSheet,
  type ServiceSwitcherSheetProps,
} from '@/features/booking/service-switcher-sheet';
import type { PublicService } from '@/features/discovery/discovery.schemas';

const SERVICES: PublicService[] = [
  {
    id: 'svc-1',
    serviceCode: 'KHAM-TQ',
    serviceName: 'Khám tổng quát',
    standardDuration: 30,
    price: 200000,
    status: 'ACTIVE',
  },
  {
    id: 'svc-2',
    serviceCode: 'XN-MAU',
    serviceName: 'Xét nghiệm máu',
    standardDuration: 15,
    price: 120000,
    status: 'ACTIVE',
  },
];

function renderSheet(overrides: Partial<ServiceSwitcherSheetProps> = {}) {
  const props: ServiceSwitcherSheetProps = {
    open: true,
    onOpenChange: jest.fn(),
    services: SERVICES,
    selectedServiceId: 'svc-1',
    onSelectService: jest.fn(),
    ...overrides,
  };

  return {
    ...render(<ServiceSwitcherSheet {...props} />),
    props,
  };
}

describe('ServiceSwitcherSheet', () => {
  it('disables submit when no service is selected', () => {
    renderSheet({ selectedServiceId: null });

    expect(screen.getByRole('button', { name: 'Xác nhận' })).toBeDisabled();
  });

  it('switches service and invokes onSelectService + onOpenChange(false) on confirm', async () => {
    const user = userEvent.setup();
    const { props } = renderSheet({ selectedServiceId: 'svc-1' });

    const secondOption = screen.getByRole('radio', { name: /Xét nghiệm máu/i });
    await user.click(secondOption);
    await user.click(screen.getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(props.onSelectService).toHaveBeenCalledWith('svc-2');
      expect(props.onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('closes without firing onSelectService when confirming the already-selected service', async () => {
    const user = userEvent.setup();
    const { props } = renderSheet({ selectedServiceId: 'svc-1' });

    await user.click(screen.getByRole('button', { name: 'Xác nhận' }));

    await waitFor(() => {
      expect(props.onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(props.onSelectService).not.toHaveBeenCalled();
  });

  it('resets uncommitted draft selection when closed and reopened', async () => {
    const user = userEvent.setup();
    const { rerender, props } = renderSheet({ open: true, selectedServiceId: 'svc-1' });

    await user.click(screen.getByRole('radio', { name: /Xét nghiệm máu/i }));
    expect(screen.getByRole('radio', { name: /Xét nghiệm máu/i })).toHaveAttribute(
      'aria-checked',
      'true'
    );

    rerender(<ServiceSwitcherSheet {...props} open={false} />);
    rerender(<ServiceSwitcherSheet {...props} open />);

    await waitFor(() => {
      expect(screen.getByRole('radio', { name: /Khám tổng quát/i })).toHaveAttribute(
        'aria-checked',
        'true'
      );
    });
  });
});
