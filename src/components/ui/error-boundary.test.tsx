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

  it('catches render errors in widget mode, hides raw internal error messages, omits links, and recovers on retry', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;

    function DynamicThrowingChild() {
      return <ThrowingChild shouldThrow={shouldThrow} />;
    }

    const { container } = render(
      <ErrorBoundary mode="widget">
        <DynamicThrowingChild />
      </ErrorBoundary>
    );

    expect(container.querySelector('[data-recovery-mode="widget"]')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Không thể hiển thị tiện ích đặt lịch')).toBeInTheDocument();
    expect(screen.queryByText(/INTERNAL_STACK_SECRET_TOKEN/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(screen.getByTestId('healthy-child')).toHaveTextContent('Nội dung ổn định');
  });

  it('renders the dark Lobby TV auto-recovery UI when mode="lobby" and recovers on retry', async () => {
    const user = userEvent.setup();
    let shouldThrow = true;

    function DynamicThrowingChild() {
      return <ThrowingChild shouldThrow={shouldThrow} />;
    }

    const { container } = render(
      <ErrorBoundary mode="lobby">
        <DynamicThrowingChild />
      </ErrorBoundary>
    );

    expect(container.querySelector('[data-recovery-mode="lobby"]')).toBeInTheDocument();
    expect(screen.getByText('Màn hình sảnh chờ tạm gián đoạn')).toBeInTheDocument();
    expect(screen.queryByText(/INTERNAL_STACK_SECRET_TOKEN/)).not.toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: 'Thử lại ngay' }));

    expect(screen.getByTestId('healthy-child')).toHaveTextContent('Nội dung ổn định');
  });
});
