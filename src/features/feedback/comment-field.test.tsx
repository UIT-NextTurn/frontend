import { fireEvent, render, screen } from '@testing-library/react';

import { FEEDBACK_COMMENT_MAX_LENGTH } from '@/features/feedback/feedback.schema';

import { CommentField } from './comment-field';

describe('CommentField', () => {
  it('shows a live counter for the current comment', () => {
    render(<CommentField value="Rất tốt" onChange={jest.fn()} />);

    expect(screen.getByText('7/500 ký tự')).toBeInTheDocument();
  });

  it('clips input at the backend limit', () => {
    const onChange = jest.fn();
    render(<CommentField value="" onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Ý kiến đóng góp (không bắt buộc)'), {
      target: { value: 'a'.repeat(FEEDBACK_COMMENT_MAX_LENGTH + 20) },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect((onChange.mock.calls[0]?.[0] as string).length).toBe(FEEDBACK_COMMENT_MAX_LENGTH);
  });
});
