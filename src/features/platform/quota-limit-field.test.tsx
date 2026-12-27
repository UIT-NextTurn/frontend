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

  it('links error alert via aria-describedby in unlimited mode', () => {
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
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Giá trị không hợp lệ.');
    expect(group).toHaveAttribute('aria-describedby', alert.id);

    const checkbox = screen.getByLabelText('Không giới hạn Hạn ngạch lịch hẹn');
    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
    expect(checkbox).toHaveAttribute('aria-describedby', alert.id);
  });
});
