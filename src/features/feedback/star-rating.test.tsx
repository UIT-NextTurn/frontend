import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';

import { StarRating } from './star-rating';

describe('StarRating', () => {
  it('renders five labelled radios with the selected score checked', () => {
    render(<StarRating value={3} onChange={jest.fn()} />);

    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(5);
    expect(screen.getByRole('radio', { name: '3 sao - Bình thường' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(screen.getByRole('radio', { name: '5 sao - Rất hài lòng' })).toHaveAttribute(
      'aria-checked',
      'false'
    );
  });

  it('reports the tapped score', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<StarRating value={null} onChange={onChange} />);

    await user.click(screen.getByRole('radio', { name: '4 sao - Hài lòng' }));

    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('disables every star while submitting', () => {
    render(<StarRating value={2} onChange={jest.fn()} disabled />);

    for (const radio of screen.getAllByRole('radio')) {
      expect(radio).toBeDisabled();
    }
  });

  it('supports roving tabIndex and arrow-key navigation across star options', async () => {
    const user = userEvent.setup();
    const onChange = jest.fn();
    render(<StarRating value={2} onChange={onChange} />);

    const star2 = screen.getByRole('radio', { name: '2 sao - Không hài lòng' });
    const star3 = screen.getByRole('radio', { name: '3 sao - Bình thường' });
    const star1 = screen.getByRole('radio', { name: '1 sao - Rất không hài lòng' });

    await user.tab();
    expect(star2).toHaveFocus();
    expect(star2).toHaveAttribute('tabindex', '0');
    expect(star3).toHaveAttribute('tabindex', '-1');
    expect(star1).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowRight>}');
    await waitFor(() => {
      expect(star3).toHaveFocus();
      expect(onChange).toHaveBeenCalledWith(3);
    });
    await user.keyboard('{/ArrowRight}');
  });

  it('forwards ref, aria-required, aria-invalid, and aria-describedby to RadioGroup', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <StarRating
        ref={ref}
        value={null}
        onChange={jest.fn()}
        aria-required="true"
        aria-invalid="true"
        aria-describedby="rating-err"
      />
    );

    const group = screen.getByRole('radiogroup', { name: 'Mức độ hài lòng' });
    expect(group).toHaveAttribute('aria-required', 'true');
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAttribute('aria-describedby', 'rating-err');

    act(() => {
      ref.current?.focus();
    });
    expect(screen.getByRole('radio', { name: '1 sao - Rất không hài lòng' })).toHaveFocus();
  });
});
