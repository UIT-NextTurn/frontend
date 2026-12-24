import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { useForm } from 'react-hook-form';

import { FormField } from './form-field';
import { Input } from './input';
import { Select } from './select';
import { Textarea } from './textarea';

describe('FormField', () => {
  it('wires deterministic useId() htmlFor and id between Label and Input', () => {
    render(
      <FormField label="Họ và tên">
        <Input type="text" />
      </FormField>
    );

    const input = screen.getByLabelText('Họ và tên');
    expect(input).toBeInTheDocument();
    expect(input.id).toBeTruthy();
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-required');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('wires aria-required, aria-invalid, and aria-describedby for hint and error states', () => {
    const { rerender } = render(
      <FormField label="Số điện thoại" required hint="Nhập 10 chữ số.">
        <Input type="tel" />
      </FormField>
    );

    const input = screen.getByLabelText('Số điện thoại');
    const hint = screen.getByText('Nhập 10 chữ số.');

    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).toHaveAttribute('aria-describedby', hint.id);
    expect(hint.id).toBe(`${input.id}-hint`);

    rerender(
      <FormField
        label="Số điện thoại"
        required
        hint="Nhập 10 chữ số."
        error="Số điện thoại không hợp lệ."
      >
        <Input type="tel" />
      </FormField>
    );

    const error = screen.getByText('Số điện thoại không hợp lệ.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', `${error.id} ${hint.id}`);
    expect(error.id).toBe(`${input.id}-error`);
    expect(error).not.toHaveAttribute('role');
  });

  it('supports Select and Textarea children via Radix Slot', () => {
    render(
      <div>
        <FormField label="Dịch vụ" error="Vui lòng chọn dịch vụ.">
          <Select>
            <option value="">Chọn dịch vụ</option>
            <option value="svc-1">Khám tổng quát</option>
          </Select>
        </FormField>
        <FormField label="Ghi chú" hint="Tối đa 255 ký tự.">
          <Textarea />
        </FormField>
      </div>
    );

    const select = screen.getByLabelText('Dịch vụ');
    const selectError = screen.getByText('Vui lòng chọn dịch vụ.');
    expect(select.tagName).toBe('SELECT');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAttribute('aria-describedby', selectError.id);

    const textarea = screen.getByLabelText('Ghi chú');
    const textareaHint = screen.getByText('Tối đa 255 ký tự.');
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(textarea).toHaveAttribute('aria-describedby', textareaHint.id);
  });

  it('forwards refs for both useRef and react-hook-form register()', () => {
    const inputRef = createRef<HTMLInputElement>();

    function RhfHarness() {
      const { register } = useForm<{ email: string }>({ defaultValues: { email: '' } });
      return (
        <FormField label="Email" required>
          <Input type="email" {...register('email')} />
        </FormField>
      );
    }

    render(
      <div>
        <FormField label="Mã cơ sở">
          <Input ref={inputRef} type="text" />
        </FormField>
        <RhfHarness />
      </div>
    );

    const codeInput = screen.getByLabelText('Mã cơ sở');
    expect(inputRef.current).toBe(codeInput);

    const emailInput = screen.getByLabelText('Email');
    expect(emailInput).toHaveAttribute('name', 'email');
    expect(emailInput).toHaveAttribute('aria-required', 'true');
  });

  it('supports labelAction, controlPrefix, externalDescribedBy, and optional errorRole', () => {
    render(
      <div>
        <p id="form-banner-error">Lỗi chung</p>
        <FormField
          label="Email nhận mã"
          labelAction={<span>Đã khóa</span>}
          controlPrefix={<span data-testid="mail-icon">@</span>}
          invalid
          externalDescribedBy="form-banner-error"
          hint="Hiệu lực 5 phút."
        >
          <Input type="email" />
        </FormField>
        <FormField label="Hạn ngạch" error="Phải >= 1." errorRole="alert" errorTestId="quota-error">
          <Input type="number" />
        </FormField>
      </div>
    );

    const emailInput = screen.getByLabelText('Email nhận mã');
    const hint = screen.getByText('Hiệu lực 5 phút.');
    expect(screen.getByText('Đã khóa')).toBeInTheDocument();
    expect(screen.getByTestId('mail-icon')).toBeInTheDocument();
    expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    expect(emailInput).toHaveAttribute('aria-describedby', `form-banner-error ${hint.id}`);

    const quotaError = screen.getByTestId('quota-error');
    expect(quotaError).toHaveAttribute('role', 'alert');
  });
});
