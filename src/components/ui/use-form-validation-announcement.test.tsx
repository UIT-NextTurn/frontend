import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { type FieldErrors, useForm } from 'react-hook-form';

import { LiveAnnouncerProvider } from './live-announcer';
import {
  extractValidationMessages,
  formatValidationErrorSummary,
  useFormValidationAnnouncement,
} from './use-form-validation-announcement';

interface SampleFormValues {
  fullName: string;
  phone: string;
}

function SampleForm({ onInvalidExtra }: { onInvalidExtra?: jest.Mock }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SampleFormValues>({
    defaultValues: { fullName: '', phone: '' },
  });

  const handleInvalid = useFormValidationAnnouncement<SampleFormValues>((formErrors) => {
    onInvalidExtra?.(formErrors);
  });

  return (
    <form onSubmit={handleSubmit(() => {}, handleInvalid)} noValidate>
      <label htmlFor="sample-name">Họ và tên</label>
      <input id="sample-name" {...register('fullName', { required: 'Vui lòng nhập họ và tên.' })} />
      {errors.fullName?.message ? <p>{errors.fullName.message}</p> : null}

      <label htmlFor="sample-phone">Số điện thoại</label>
      <input
        id="sample-phone"
        {...register('phone', { required: 'Vui lòng nhập số điện thoại.' })}
      />
      {errors.phone?.message ? <p>{errors.phone.message}</p> : null}

      <button type="submit">Gửi biểu mẫu</button>
    </form>
  );
}

describe('useFormValidationAnnouncement', () => {
  it('extracts messages in field order, preserves duplicate messages across distinct fields, and skips ref cycles', () => {
    const refNode: Record<string, unknown> = { tagName: 'INPUT' };
    refNode.self = refNode;

    const errors = {
      first: { type: 'required', message: 'Trường bắt buộc.', ref: refNode },
      nested: {
        child: { type: 'min', message: 'Phải >= 1.' },
      },
      list: [{ type: 'required', message: 'Trường bắt buộc.' }],
      blank: { type: 'custom', message: '   ' },
    } as unknown as FieldErrors;

    expect(extractValidationMessages(errors)).toEqual([
      'Trường bắt buộc.',
      'Phải >= 1.',
      'Trường bắt buộc.',
    ]);
    expect(formatValidationErrorSummary(errors)).toBe('Có 3 lỗi cần kiểm tra: Trường bắt buộc.');
    expect(formatValidationErrorSummary({})).toBeNull();
  });

  it('announces error count and first invalid message assertively and mutates text on repeat submit', async () => {
    const onInvalidExtra = jest.fn();

    render(
      <LiveAnnouncerProvider>
        <SampleForm onInvalidExtra={onInvalidExtra} />
      </LiveAnnouncerProvider>
    );

    const submitButton = screen.getByRole('button', { name: 'Gửi biểu mẫu' });
    const assertiveRegion = screen.getByRole('alert');
    expect(assertiveRegion).toHaveAttribute('data-live-announcer', 'assertive');
    expect(assertiveRegion).toHaveTextContent('');

    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(assertiveRegion.textContent).toBe('Có 2 lỗi cần kiểm tra: Vui lòng nhập họ và tên.');
    });
    expect(onInvalidExtra).toHaveBeenCalledTimes(1);

    const firstAnnouncement = assertiveRegion.textContent;

    // Repeated invalid submit with identical inputs must produce a distinct DOM string for VoiceOver.
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(onInvalidExtra).toHaveBeenCalledTimes(2);
    });
    expect(assertiveRegion.textContent).not.toBe(firstAnnouncement);
    expect(assertiveRegion.textContent).toContain(
      'Có 2 lỗi cần kiểm tra: Vui lòng nhập họ và tên.'
    );
  });

  it('announces fallback message when FieldErrors has keys without string messages', () => {
    function FallbackHarness() {
      const handleInvalid = useFormValidationAnnouncement();
      return (
        <button
          type="button"
          onClick={() => handleInvalid({ fieldA: { type: 'required' } } as FieldErrors)}
        >
          Trigger Fallback
        </button>
      );
    }

    render(
      <LiveAnnouncerProvider>
        <FallbackHarness />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Fallback' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Vui lòng kiểm tra lại các trường thông tin chưa hợp lệ.'
    );
  });
});
