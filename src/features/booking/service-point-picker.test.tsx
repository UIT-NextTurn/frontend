import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { BookingStepper } from './booking-stepper';
import { ServicePointDirectoryPicker } from './service-point-picker';

describe('BookingStepper and ServicePointDirectoryPicker', () => {
  it('marks the active step with aria-current="step"', () => {
    render(<BookingStepper currentStep={2} />);

    const step2 = screen.getByText(/Chọn khung giờ/i).closest('li');
    expect(step2).toHaveAttribute('aria-current', 'step');
    const step1 = screen.getByText(/Dịch vụ & điểm phục vụ/i).closest('li');
    expect(step1).not.toHaveAttribute('aria-current');
  });

  it('stacks BookingStepper into one column below sm and wraps step labels without line-clamp-2', () => {
    render(<BookingStepper currentStep={1} />);

    const list = screen.getByRole('list');
    const listClasses = list.className.split(/\s+/);
    expect(listClasses).toContain('grid-cols-1');
    expect(listClasses).toContain('sm:grid-cols-3');
    expect(listClasses).not.toContain('grid-cols-3');

    const labels = [
      screen.getByText('Dịch vụ & điểm phục vụ'),
      screen.getByText('Chọn khung giờ'),
      screen.getByText('Thông tin liên hệ'),
    ];

    for (const label of labels) {
      const labelClasses = label.className.split(/\s+/);
      expect(labelClasses).not.toContain('line-clamp-2');
      expect(labelClasses).toContain('min-w-0');
      expect(labelClasses).toContain('break-words');

      const item = label.closest('li');
      expect(item).not.toBeNull();
      expect(item?.className.split(/\s+/)).toContain('min-h-[44px]');
    }
  });

  it('hides the Điểm phục vụ picker completely when servicePointSelectionMode is NONE', () => {
    const { container } = render(
      <ServicePointDirectoryPicker
        servicePointSelectionMode="NONE"
        servicePoints={[]}
        selectedServicePointId={null}
        onSelectServicePoint={jest.fn()}
      />
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('defaults to Để cơ sở sắp xếp under OPTIONAL and lets customer pick an explicit Service Point', async () => {
    const user = userEvent.setup();
    const onSelect = jest.fn();

    render(
      <ServicePointDirectoryPicker
        servicePointSelectionMode="OPTIONAL"
        servicePoints={[
          {
            id: 'sp-1',
            staffCode: 'STAFF-01',
            fullName: 'Bác sĩ Lan',
            availableDates: ['2026-12-12'],
          },
          {
            id: 'sp-2',
            staffCode: 'STAFF-02',
            fullName: 'Phòng C302',
            availableDates: ['2026-12-13'],
          },
        ]}
        selectedServicePointId={null}
        onSelectServicePoint={onSelect}
      />
    );

    const pooledBtn = screen.getByRole('radio', { name: /Để cơ sở sắp xếp/i });
    expect(pooledBtn).toBeChecked();
    expect(pooledBtn.className).toMatch(/min-h-\[48px\]/);

    const lanBtn = screen.getByRole('radio', { name: /Bác sĩ Lan/i });
    await user.click(lanBtn);
    expect(onSelect).toHaveBeenCalledWith('sp-1');
  });

  it('supports roving tabIndex, arrow-key navigation, and displays a non-color checkmark on the selected card', async () => {
    const user = userEvent.setup();
    const onSelect = jest.fn();

    render(
      <ServicePointDirectoryPicker
        servicePointSelectionMode="OPTIONAL"
        servicePoints={[
          {
            id: 'sp-1',
            staffCode: 'STAFF-01',
            fullName: 'Bác sĩ Lan',
            availableDates: ['2026-12-12'],
          },
          {
            id: 'sp-2',
            staffCode: 'STAFF-02',
            fullName: 'Phòng C302',
            availableDates: ['2026-12-13'],
          },
        ]}
        selectedServicePointId={null}
        onSelectServicePoint={onSelect}
      />
    );

    const pooled = screen.getByRole('radio', { name: /Để cơ sở sắp xếp/i });
    const lan = screen.getByRole('radio', { name: /Bác sĩ Lan/i });
    const room = screen.getByRole('radio', { name: /Phòng C302/i });

    const indicator = pooled.querySelector('[data-selected-indicator="true"]');
    expect(indicator).not.toBeNull();
    expect(indicator).toHaveAttribute('aria-hidden', 'true');
    expect(lan.querySelector('[data-selected-indicator="true"]')).toBeNull();

    await user.tab();
    expect(pooled).toHaveFocus();
    expect(pooled).toHaveAttribute('tabindex', '0');
    expect(lan).toHaveAttribute('tabindex', '-1');
    expect(room).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowRight>}');
    await waitFor(() => {
      expect(lan).toHaveFocus();
      expect(onSelect).toHaveBeenCalledWith('sp-1');
    });
    await user.keyboard('{/ArrowRight}');
  });
});
