import { render, screen } from '@testing-library/react';
import type { FieldErrors } from 'react-hook-form';

import { FormErrorSummary } from './form-error-summary';

describe('FormErrorSummary', () => {
  it('renders nothing when there are no errors or show is false', () => {
    const { container, rerender } = render(<FormErrorSummary errors={{}} />);
    expect(container).toBeEmptyDOMElement();

    const errors = {
      email: { type: 'required', message: 'Email là bắt buộc.' },
    } as FieldErrors;

    rerender(<FormErrorSummary errors={errors} show={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a named destructive Alert region with error count and no ad-hoc role="alert" by default', () => {
    const errors = {
      fullName: { type: 'required', message: 'Họ và tên là bắt buộc.' },
      phone: { type: 'pattern', message: 'Số điện thoại không hợp lệ.' },
    } as FieldErrors;

    render(<FormErrorSummary errors={errors} />);

    const region = screen.getByRole('region', { name: 'Có 2 lỗi cần kiểm tra' });
    expect(region).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Vui lòng kiểm tra và chỉnh sửa các trường được đánh dấu bên dưới trước khi gửi lại.'
      )
    ).toBeInTheDocument();
  });

  it('supports optional message list rendering and custom title/role', () => {
    const errors = {
      fullName: { type: 'required', message: 'Họ và tên là bắt buộc.' },
    } as FieldErrors;

    render(
      <FormErrorSummary errors={errors} title="Biểu mẫu chưa hợp lệ" showMessages role="alert" />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Biểu mẫu chưa hợp lệ');
    expect(alert).toHaveTextContent('Họ và tên là bắt buộc.');
  });
});
