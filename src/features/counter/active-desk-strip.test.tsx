import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';

import type { CounterService } from './counter-snapshot.schema';
import { ActiveDeskStrip, type ActiveDeskStripProps } from './active-desk-strip';

const services: CounterService[] = [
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
  {
    id: 'svc-2',
    serviceCode: 'SVC-0002',
    serviceName: 'Tư vấn',
    standardDuration: 30,
    price: 250000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  },
];

function buildProps(overrides: Partial<ActiveDeskStripProps> = {}): ActiveDeskStripProps {
  const inputRef = overrides.callLabelInputRef ?? createRef<HTMLInputElement>();
  return {
    services,
    selectedServiceId: 'svc-1',
    onServiceChange: jest.fn(),
    callLabel: 'Quầy 02',
    onCallLabelChange: jest.fn(),
    onCallLabelBlur: jest.fn(),
    callLabelError: null,
    callLabelInputRef: inputRef,
    recentCallLabels: ['Quầy 01', 'Phòng 201'],
    onSelectRecentCallLabel: jest.fn(),
    countdownSeconds: 7,
    isRefreshing: false,
    onRefresh: jest.fn(),
    ...overrides,
  };
}

describe('ActiveDeskStrip', () => {
  it('renders the pinned 64px strip with Service selector, Call Label input, recents, and countdown', () => {
    const props = buildProps();
    render(<ActiveDeskStrip {...props} />);

    expect(screen.getByTestId('active-desk-strip').className).toContain('h-16');
    expect(screen.getByTestId('active-desk-strip').className).toContain('sticky');
    expect(screen.getByTestId('active-desk-strip').className).toContain('top-0');

    const serviceSelect = screen.getByLabelText('Dịch vụ đang phụ trách');
    expect(serviceSelect).toHaveValue('svc-1');
    expect(screen.getByRole('option', { name: 'Chọn dịch vụ' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Khám tổng quát' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Tư vấn' })).toBeInTheDocument();

    const callLabelInput = screen.getByLabelText('Quầy phục vụ');
    expect(callLabelInput).toHaveValue('Quầy 02');
    expect(callLabelInput).toHaveAttribute('maxlength', '50');
    expect(screen.getByRole('group', { name: 'Quầy phục vụ gần đây' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Quầy 01' })).toBeInTheDocument();
    expect(screen.getByText('Làm mới sau 7s')).toBeInTheDocument();
    expect(screen.getByTestId('refresh-countdown')).not.toHaveAttribute('aria-live');
    expect(screen.getByRole('button', { name: 'Làm mới' })).toBeEnabled();
  });

  it('emits Service selection changes including clearing the scope', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    render(<ActiveDeskStrip {...props} />);

    const serviceSelect = screen.getByLabelText('Dịch vụ đang phụ trách');
    await user.selectOptions(serviceSelect, 'svc-2');
    expect(props.onServiceChange).toHaveBeenCalledWith('svc-2');

    await user.selectOptions(serviceSelect, '');
    expect(props.onServiceChange).toHaveBeenLastCalledWith(null);
  });

  it('emits Call Label edits, blur trimming, and recent quick-pick clicks', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    const { rerender } = render(<ActiveDeskStrip {...props} />);

    const input = screen.getByLabelText('Quầy phục vụ');
    await user.type(input, '1');
    expect(props.onCallLabelChange).toHaveBeenCalledWith('Quầy 021');

    await user.tab();
    expect(props.onCallLabelBlur).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Phòng 201' }));
    expect(props.onSelectRecentCallLabel).toHaveBeenCalledWith('Phòng 201');

    rerender(<ActiveDeskStrip {...props} recentCallLabels={[]} />);
    expect(screen.queryByRole('group', { name: 'Quầy phục vụ gần đây' })).not.toBeInTheDocument();
  });

  it('shows the Call Label validation message and marks the input invalid', () => {
    render(
      <ActiveDeskStrip
        {...buildProps({
          callLabel: '',
          callLabelError: 'Nhập quầy phục vụ trước khi gọi số',
        })}
      />
    );

    const input = screen.getByLabelText('Quầy phục vụ');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'counter-call-label-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Nhập quầy phục vụ trước khi gọi số');
  });

  it('triggers manual refresh and disables the control while refreshing', async () => {
    const user = userEvent.setup();
    const props = buildProps();
    const { rerender } = render(<ActiveDeskStrip {...props} />);

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);

    rerender(<ActiveDeskStrip {...props} isRefreshing />);
    const button = screen.getByRole('button', { name: 'Làm mới' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');

    rerender(<ActiveDeskStrip {...props} countdownSeconds={10} />);
    expect(screen.getByText('Làm mới sau 10s')).toBeInTheDocument();
  });
});
