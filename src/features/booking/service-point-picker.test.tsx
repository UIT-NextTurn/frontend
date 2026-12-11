import { render, screen } from '@testing-library/react';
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

  it('hides the Điểm phục vụ picker completely when specialistSelectionMode is NONE', () => {
    const { container } = render(
      <ServicePointDirectoryPicker
        specialistSelectionMode="NONE"
        specialists={[]}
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
        specialistSelectionMode="OPTIONAL"
        specialists={[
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
});
