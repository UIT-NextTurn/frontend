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

  it('uses a native 2px CSS focus outline for Forced Colors compatibility and supports inverse focusTone', () => {
    const { rerender } = render(<SkipLink />);

    const defaultLink = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    const defaultTokens = defaultLink.className.split(/\s+/);
    expect(defaultTokens).toContain('focus:outline-2');
    expect(defaultTokens).toContain('focus:outline-offset-2');
    expect(defaultTokens).toContain('focus:outline-nt-focus-ring');
    expect(defaultTokens).not.toContain('focus:outline-none');
    expect(defaultLink.className).not.toContain('focus:ring-');

    rerender(<SkipLink focusTone="inverse" />);
    const inverseLink = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    const inverseTokens = inverseLink.className.split(/\s+/);
    expect(inverseTokens).toContain('focus:outline-2');
    expect(inverseTokens).toContain('focus:outline-offset-2');
    expect(inverseTokens).toContain('focus:outline-nt-focus-ring-inverse');
    expect(inverseTokens).not.toContain('focus:outline-nt-focus-ring');
    expect(inverseTokens).not.toContain('focus:outline-none');
  });
});
