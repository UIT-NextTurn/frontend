import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { ErrorBoundary } from './error-boundary';

interface ThrowingChildProps {
  shouldThrow: boolean;
}

function ThrowingChild({ shouldThrow }: ThrowingChildProps) {
  if (shouldThrow) {
    throw new Error('INTERNAL_STACK_SECRET_TOKEN');
  }
  return <div data-testid="healthy-child">Nội dung ổn định</div>;
}

describe('ErrorBoundary', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('catches render errors, hides raw internal error messages, and recovers on retry', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;

    function DynamicThrowingChild() {
      return <ThrowingChild shouldThrow={shouldThrow} />;
    }

    render(
      <ErrorBoundary mode="operational" onReset={() => undefined}>
        <DynamicThrowingChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Đã xảy ra sự cố hiển thị')).toBeInTheDocument();
    expect(screen.queryByText(/INTERNAL_STACK_SECRET_TOKEN/)).not.toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(screen.getByTestId('healthy-child')).toHaveTextContent('Nội dung ổn định');
  });

  it('renders the dark Lobby TV auto-recovery UI when mode="lobby"', () => {
    const { container } = render(
      <ErrorBoundary mode="lobby">
        <ThrowingChild shouldThrow />
      </ErrorBoundary>
    );

    expect(container.querySelector('[data-recovery-mode="lobby"]')).toBeInTheDocument();
    expect(screen.getByText('Màn hình sảnh chờ tạm gián đoạn')).toBeInTheDocument();
  });

  it('renders an iframe-safe widget recovery card with no links when mode="widget"', () => {
    const { container } = render(
      <ErrorBoundary mode="widget">
        <ThrowingChild shouldThrow />
      </ErrorBoundary>
    );

    expect(container.querySelector('[data-recovery-mode="widget"]')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('resets automatically when resetKeys change', () => {
    const { rerender } = render(
      <ErrorBoundary resetKeys={['v1']}>
        <ThrowingChild shouldThrow />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(
      <ErrorBoundary resetKeys={['v2']}>
        <ThrowingChild shouldThrow={false} />
      </ErrorBoundary>
    );

    expect(screen.getByTestId('healthy-child')).toBeInTheDocument();
  });
});
