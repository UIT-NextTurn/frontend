import { useQueryClient } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { useQueryState } from 'nuqs';

import RootLayout from './layout';

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
  useSearchParams: () => new URLSearchParams('tab=overview'),
  usePathname: () => '/',
}));

function ProviderProbe() {
  const queryClient = useQueryClient();
  const [tab] = useQueryState('tab');

  return (
    <div data-testid="probe" data-has-client={String(Boolean(queryClient))}>
      {tab ?? 'none'}
    </div>
  );
}

describe('RootLayout', () => {
  it('sets lang="vi" and mounts TanStack Query and NuqsAdapter providers', () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      render(
        <RootLayout>
          <ProviderProbe />
        </RootLayout>
      );

      const htmlElement = document.querySelector('html');
      expect(htmlElement).toHaveAttribute('lang', 'vi');

      const probe = screen.getByTestId('probe');
      const bodyElement = probe.closest('body');
      expect(bodyElement).not.toBeNull();
      expect(bodyElement?.className).toContain('bg-nt-paper');
      expect(bodyElement?.className).toContain('text-nt-ink');
      expect(bodyElement?.className).toContain('font-sans');
      expect(bodyElement?.className).toContain('antialiased');

      expect(probe).toHaveAttribute('data-has-client', 'true');
      expect(probe).toHaveTextContent('overview');
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
