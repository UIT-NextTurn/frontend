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
});
