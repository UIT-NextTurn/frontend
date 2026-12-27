import { fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';

import { QuotaLimitField } from './quota-limit-field';

function ControlledQuotaField({
  initialValue,
  allowUnlimited = true,
  error,
}: {
  initialValue: number | string;
  allowUnlimited?: boolean;
  error?: string;
}) {
  const [value, setValue] = useState<number | string>(initialValue);
  const inputRef = createRef<HTMLInputElement>();

  return (
    <div>
      <QuotaLimitField
        ref={inputRef}
        id="test-quota"
        label="Hạn ngạch dịch vụ"
        value={value}
        onChange={setValue}
        allowUnlimited={allowUnlimited}
        fallbackFiniteValue={100}
        error={error}
      />
      <button type="button" onClick={() => inputRef.current?.focus()}>
        Focus field
      </button>
    </div>
  );
}

describe('QuotaLimitField', () => {
  it('forwards ref to the numeric input when allowUnlimited is false', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <QuotaLimitField
        ref={ref}
        id="max-staffs"
        label="Hạn ngạch nhân sự"
        value={20}
        onChange={jest.fn()}
      />
    );

    const input = screen.getByLabelText('Hạn ngạch nhân sự');
    expect(ref.current).toBe(input);
    ref.current?.focus();
    expect(input).toHaveFocus();
  });

  it('uses fieldset and legend with no label htmlFor targeting <p> in unlimited mode and switches ref cleanly', () => {
    const { container } = render(<ControlledQuotaField initialValue={50} />);

    // Finite mode: label associates with numeric input and ref focuses it
    const numericInput = screen.getByLabelText('Hạn ngạch dịch vụ');
    expect(numericInput).toHaveAttribute('type', 'number');
    fireEvent.click(screen.getByRole('button', { name: 'Focus field' }));
    expect(numericInput).toHaveFocus();

    // Toggle to unlimited mode
    const checkbox = screen.getByLabelText('Không giới hạn Hạn ngạch dịch vụ');
    fireEvent.click(checkbox);

    // Semantic fieldset + legend replaces FormField, with no <label htmlFor> targeting a <p>
    expect(screen.getByRole('group', { name: 'Hạn ngạch dịch vụ' })).toBeInTheDocument();
    expect(container.querySelector('label[for="test-quota"]')).toBeNull();
    expect(screen.queryByLabelText('Hạn ngạch dịch vụ')).not.toBeInTheDocument();

    // Ref now focuses the unlimited checkbox
    fireEvent.click(screen.getByRole('button', { name: 'Focus field' }));
    expect(checkbox).toHaveFocus();

    // Toggle back to finite mode: ref focuses restored numeric input again
    fireEvent.click(checkbox);
    const restoredInput = screen.getByLabelText('Hạn ngạch dịch vụ');
    expect(restoredInput).toHaveValue(50);
    fireEvent.click(screen.getByRole('button', { name: 'Focus field' }));
    expect(restoredInput).toHaveFocus();
  });

  it('links inline error via aria-describedby in unlimited mode without role="alert"', () => {
    render(
      <QuotaLimitField
        id="quota-unlimited-err"
        label="Hạn ngạch lịch hẹn"
        value={-1}
        onChange={jest.fn()}
        allowUnlimited
        error="Giá trị không hợp lệ."
      />
    );

    const group = screen.getByRole('group', { name: 'Hạn ngạch lịch hẹn' });
    const errorMessage = screen.getByText('Giá trị không hợp lệ.');
    expect(errorMessage).not.toHaveAttribute('role');
    expect(group).toHaveAttribute('aria-describedby', errorMessage.id);

    const checkbox = screen.getByLabelText('Không giới hạn Hạn ngạch lịch hẹn');
    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
    expect(checkbox).toHaveAttribute('aria-describedby', errorMessage.id);
  });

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
