import { render, screen } from '@testing-library/react';

import { BookingStepper } from './booking-stepper';

describe('BookingStepper', () => {
  it('uses border-nt-tenant-brand-border on the current step and marks completed/upcoming steps', () => {
    render(<BookingStepper currentStep={2} />);

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);

    // Step 1: completed
    expect(items[0]).not.toHaveAttribute('aria-current');
    expect(items[0].className).toContain('border-nt-moss-border');
    expect(items[0].className).toContain('bg-nt-moss-wash');

    // Step 2: current
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    const currentClasses = items[1].className.split(/\s+/);
    expect(currentClasses).toContain('border-nt-tenant-brand-border');
    expect(currentClasses).toContain('bg-nt-tenant-brand-wash');
    expect(currentClasses).toContain('forced-colors:border-2');
    expect(currentClasses).not.toContain('border-nt-tenant-brand');

    // Step 3: upcoming
    expect(items[2]).not.toHaveAttribute('aria-current');
    expect(items[2].className).toContain('border-nt-rule');
  });

  it('marks step 2 as done when on step 3 with an active hold', () => {
    render(<BookingStepper currentStep={3} hasHold />);

    const items = screen.getAllByRole('listitem');
    expect(items[1].className).toContain('border-nt-moss-border');
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(items[2].className.split(/\s+/)).toContain('border-nt-tenant-brand-border');
  });
});
