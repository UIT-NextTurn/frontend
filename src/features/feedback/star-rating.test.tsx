import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
});
