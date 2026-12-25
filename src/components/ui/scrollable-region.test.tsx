import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';

import { ScrollableRegion } from '@/components/ui/scrollable-region';

describe('ScrollableRegion', () => {
  it('renders a keyboard-focusable region with required aria-label, focus ring, and forwarded ref', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLDivElement>();

    render(
      <ScrollableRegion
        ref={ref}
        data-testid="test-scroll-region"
        aria-label="Bảng dữ liệu có thể cuộn"
        className="overscroll-x-contain"
      >
        <div>Nội dung bảng</div>
      </ScrollableRegion>
    );

    const region = screen.getByRole('region', { name: 'Bảng dữ liệu có thể cuộn' });
    expect(region).toBe(ref.current);
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass(
      'overflow-x-auto',
      'overscroll-x-contain',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-nt-focus-ring'
    );

    await user.tab();
    expect(region).toHaveFocus();
  });
});
