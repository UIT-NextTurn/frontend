import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { SkipLink } from './skip-link';

describe('SkipLink', () => {
  it('renders a visually hidden skip link targeting #main-content by default', () => {
    render(<SkipLink />);

    const link = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    expect(link).toHaveAttribute('href', '#main-content');
    expect(link.className).toContain('sr-only');
    expect(link.className).toContain('focus:not-sr-only');
    expect(link.className).toContain('focus:z-50');
  });

  it('supports custom href, label, and keyboard focus reveal', async () => {
    const user = userEvent.setup();
    render(
      <div>
        <SkipLink href="#custom-target" label="Bỏ qua điều hướng" />
        <main id="custom-target" tabIndex={-1}>
          Content
        </main>
      </div>
    );

    await user.tab();
    const link = screen.getByRole('link', { name: 'Bỏ qua điều hướng' });
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute('href', '#custom-target');
  });

  it('uses a two-color focus indicator with native 2px CSS outline and opaque light halo for Forced Colors and light/dark surface contrast', () => {
    render(<SkipLink />);

    const link = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    const tokens = link.className.split(/\s+/);
    expect(tokens).toContain('focus:outline-2');
    expect(tokens).toContain('focus:outline-offset-2');
    expect(tokens).toContain('focus:outline-nt-focus-ring');
    expect(tokens).toContain('focus:shadow-nt-skip-link-focus');
    expect(tokens).not.toContain('focus:outline-none');
    expect(tokens).not.toContain('focus:outline-nt-focus-ring-inverse');
    expect(tokens).not.toContain('focus:shadow-nt-modal');
    expect(link.className).not.toContain('focus:ring-');
  });
});
