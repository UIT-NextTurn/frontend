import { act, fireEvent, render, screen } from '@testing-library/react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { FEEDBACK_COMMENT_MAX_LENGTH } from '@/features/feedback/feedback.schema';

import { CommentField } from './comment-field';

describe('CommentField', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows a counter without per-keystroke aria-live for the current comment', () => {
    render(<CommentField value="Rất tốt" onChange={jest.fn()} />);

    const counter = screen.getByText('7/500 ký tự');
    expect(counter).toBeInTheDocument();
    expect(counter).not.toHaveAttribute('aria-live');
  });

  it('announces only at 80%, 95%, and 100% character thresholds via LiveAnnouncer', () => {
    jest.useFakeTimers();

    const { rerender } = render(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <CommentField value="Xin chào" onChange={jest.fn()} />
      </LiveAnnouncerProvider>
    );

    const politeRegion = screen.getByRole('status');
    expect(politeRegion).toHaveTextContent('');

    // Below 80% (399 chars) -> no announcement
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <CommentField value={'a'.repeat(399)} onChange={jest.fn()} />
      </LiveAnnouncerProvider>
    );
    expect(politeRegion).toHaveTextContent('');

    // Cross 80% (400 chars) -> announces politely
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <CommentField value={'a'.repeat(400)} onChange={jest.fn()} />
      </LiveAnnouncerProvider>
    );
    expect(politeRegion).toHaveTextContent(/400 trên 500 ký tự/i);

    act(() => {
      jest.advanceTimersByTime(100);
    });

    // Cross 95% (475 chars) -> announces politely
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <CommentField value={'a'.repeat(475)} onChange={jest.fn()} />
      </LiveAnnouncerProvider>
    );
    expect(politeRegion).toHaveTextContent(/475 trên 500 ký tự/i);

    act(() => {
      jest.advanceTimersByTime(100);
    });

    // Cross 100% (500 chars) -> announces politely
    rerender(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <CommentField value={'a'.repeat(500)} onChange={jest.fn()} />
      </LiveAnnouncerProvider>
    );
    expect(politeRegion).toHaveTextContent(/giới hạn tối đa 500 ký tự/i);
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
