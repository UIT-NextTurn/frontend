import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CriteriaTags } from './criteria-tags';

describe('CriteriaTags', () => {
  it('renders nothing when the backend suggests no tags', () => {
    const { container } = render(<CriteriaTags tags={[]} selected={[]} onToggle={jest.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('marks selected chips as pressed and toggles them', async () => {
    const user = userEvent.setup();
    const onToggle = jest.fn();
    render(
      <CriteriaTags
        tags={['Thái độ phục vụ', 'Thời gian chờ']}
        selected={['Thời gian chờ']}
        onToggle={onToggle}
      />
    );

    expect(screen.getByRole('button', { name: 'Thời gian chờ' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: 'Thái độ phục vụ' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );

    await user.click(screen.getByRole('button', { name: 'Thái độ phục vụ' }));
    expect(onToggle).toHaveBeenCalledWith('Thái độ phục vụ');
  });
});
