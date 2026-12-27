import { fireEvent, render, screen } from '@testing-library/react';

import { QuotaLimitField } from './quota-limit-field';

describe('QuotaLimitField', () => {
  it('renders inline errors without role="alert" on both finite and unlimited branches while preserving aria-invalid and aria-describedby', () => {
    const onBlurFinite = jest.fn();
    const onBlurUnlimited = jest.fn();

    render(
      <div>
        <QuotaLimitField
          id="quota-staff"
          label="Nhân sự tối đa"
          value={0}
          onChange={jest.fn()}
          onBlur={onBlurFinite}
          error="Hạn ngạch nhân sự phải >= 1."
        />
        <QuotaLimitField
          id="quota-tickets"
          label="Vé mỗi ngày"
          value={0}
          onChange={jest.fn()}
          onBlur={onBlurUnlimited}
          allowUnlimited
          error="Phải là số nguyên >= 1 hoặc chọn Không giới hạn."
        />
      </div>
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const staffInput = screen.getByLabelText('Nhân sự tối đa');
    const staffError = screen.getByText('Hạn ngạch nhân sự phải >= 1.');
    expect(staffInput).toHaveAttribute('aria-invalid', 'true');
    expect(staffInput).toHaveAttribute('aria-describedby', staffError.id);
    expect(staffError).not.toHaveAttribute('role');

    const ticketsInput = screen.getByLabelText('Vé mỗi ngày');
    const ticketsError = screen.getByText('Phải là số nguyên >= 1 hoặc chọn Không giới hạn.');
    expect(ticketsInput).toHaveAttribute('aria-invalid', 'true');
    expect(ticketsInput).toHaveAttribute('aria-describedby', ticketsError.id);
    expect(ticketsError).not.toHaveAttribute('role');

    fireEvent.blur(staffInput);
    fireEvent.blur(ticketsInput);
    expect(onBlurFinite).toHaveBeenCalledTimes(1);
    expect(onBlurUnlimited).toHaveBeenCalledTimes(1);
  });
});
