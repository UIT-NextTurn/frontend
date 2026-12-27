import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';

import { RadioCardGroup, RadioCardItem, RadioGroup, RadioGroupItem } from './radio-card-group';

function ControlledRadioCardHarness() {
  const [selected, setSelected] = useState('alpha');

  return (
    <RadioCardGroup aria-label="Options" value={selected} onValueChange={setSelected}>
      <RadioCardItem value="alpha">Alpha</RadioCardItem>
      <RadioCardItem value="beta" disabled>
        Beta
      </RadioCardItem>
      <RadioCardItem value="gamma">Gamma</RadioCardItem>
    </RadioCardGroup>
  );
}

describe('RadioCardGroup and RadioGroup', () => {
  it('supports single tab stop, arrow-key navigation, disabled skipping, and non-color checkmark cue', async () => {
    const user = userEvent.setup();

    render(<ControlledRadioCardHarness />);

    const alpha = screen.getByRole('radio', { name: 'Alpha' });
    const beta = screen.getByRole('radio', { name: 'Beta' });
    const gamma = screen.getByRole('radio', { name: 'Gamma' });

    await user.tab();
    expect(alpha).toHaveFocus();
    expect(alpha).toBeChecked();
    expect(alpha).toHaveAttribute('tabindex', '0');
    expect(gamma).toHaveAttribute('tabindex', '-1');
    expect(beta).toBeDisabled();

    // Non-color checkmark icon is rendered only on the selected card
    const alphaIndicator = alpha.querySelector('[data-selected-indicator="true"]');
    expect(alphaIndicator).not.toBeNull();
    expect(alphaIndicator).toHaveAttribute('aria-hidden', 'true');
    expect(gamma.querySelector('[data-selected-indicator="true"]')).toBeNull();

    // Arrow key skips disabled "Beta" and selects "Gamma"
    await user.keyboard('{ArrowDown>}');
    await waitFor(() => {
      expect(gamma).toHaveFocus();
      expect(gamma).toBeChecked();
    });
    await user.keyboard('{/ArrowDown}');
    expect(alpha).not.toBeChecked();

    expect(alpha.querySelector('[data-selected-indicator="true"]')).toBeNull();
    const gammaIndicator = gamma.querySelector('[data-selected-indicator="true"]');
    expect(gammaIndicator).not.toBeNull();
    expect(gammaIndicator).toHaveAttribute('aria-hidden', 'true');
  });

  it('supports roving tabIndex and arrow navigation in base RadioGroup', async () => {
    const user = userEvent.setup();
    const onValueChange = jest.fn();

    render(
      <RadioGroup aria-label="Base group" defaultValue="1" onValueChange={onValueChange}>
        <RadioGroupItem value="1" aria-label="One" />
        <RadioGroupItem value="2" aria-label="Two" disabled />
        <RadioGroupItem value="3" aria-label="Three" />
      </RadioGroup>
    );

    const one = screen.getByRole('radio', { name: 'One' });
    const three = screen.getByRole('radio', { name: 'Three' });

    await user.tab();
    expect(one).toHaveFocus();
    expect(one).toHaveAttribute('tabindex', '0');
    expect(three).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowRight>}');
    await waitFor(() => {
      expect(three).toHaveFocus();
      expect(three).toBeChecked();
    });
    await user.keyboard('{/ArrowRight}');
    expect(onValueChange).toHaveBeenCalledWith('3');
  });

  it('delegates ref.focus() to the checked radio or first enabled radio and preserves DOM access', () => {
    const uncheckedRef = createRef<HTMLDivElement>();
    const { rerender } = render(
      <RadioCardGroup ref={uncheckedRef} aria-label="Services" value="">
        <RadioCardItem value="disabled-first" disabled>
          Disabled First
        </RadioCardItem>
        <RadioCardItem value="enabled-first">Enabled First</RadioCardItem>
        <RadioCardItem value="enabled-second">Enabled Second</RadioCardItem>
      </RadioCardGroup>
    );

    expect(uncheckedRef.current?.getAttribute('role')).toBe('radiogroup');
    act(() => {
      uncheckedRef.current?.focus();
    });
    expect(screen.getByRole('radio', { name: 'Enabled First' })).toHaveFocus();

    const checkedRef = createRef<HTMLDivElement>();
    rerender(
      <RadioGroup ref={checkedRef} aria-label="Scores" value="2">
        <RadioGroupItem value="1" aria-label="One" />
        <RadioGroupItem value="2" aria-label="Two" />
      </RadioGroup>
    );

    act(() => {
      checkedRef.current?.focus();
    });
    expect(screen.getByRole('radio', { name: 'Two' })).toHaveFocus();
  });
});
