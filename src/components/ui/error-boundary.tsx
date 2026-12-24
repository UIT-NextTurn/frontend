'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';

import { LobbyAutoRecoveryView } from '@/components/ui/lobby-auto-recovery-view';
import {
  RouteRecoveryView,
  type RecoveryLinkAction,
  type RecoveryMode,
} from '@/components/ui/route-recovery-view';

export interface ErrorBoundaryFallbackProps {
  error: Error;
  reset: () => void;
}

export interface ErrorBoundaryProps {
  children: ReactNode;
  mode?: RecoveryMode;
  contained?: boolean;
  title?: string;
  description?: string;
  alertTitle?: string;
  alertMessage?: string;
  retryLabel?: string;
  primaryAction?: RecoveryLinkAction;
  secondaryAction?: RecoveryLinkAction;
  fallback?: ReactNode | ((props: ErrorBoundaryFallbackProps) => ReactNode);
  resetKeys?: readonly unknown[];
  onReset?: () => void;
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

function areResetKeysDifferent(
  previous: readonly unknown[] | undefined,
  next: readonly unknown[] | undefined
): boolean {
  if (!previous || !next) {
    return previous !== next;
  }
  if (previous.length !== next.length) {
    return true;
  }
  return previous.some((value, index) => !Object.is(value, next[index]));
}

/**
 * Reusable client React ErrorBoundary for isolating render faults inside
 * high-risk client widgets such as `LobbyDisplayBoard` and `WidgetShell`.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public override componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.props.onError?.(error, errorInfo);
  }

  public override componentDidUpdate(previousProps: ErrorBoundaryProps): void {
    if (
      this.state.error !== null &&
      areResetKeysDifferent(previousProps.resetKeys, this.props.resetKeys)
    ) {
      this.reset();
    }
  }

  private readonly reset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  public override render(): ReactNode {
    const { error } = this.state;
    if (error === null) {
      return this.props.children;
    }

    const {
      fallback,
      mode = 'operational',
      contained = true,
      title,
      description,
      alertTitle,
      alertMessage,
      retryLabel,
      primaryAction,
      secondaryAction,
    } = this.props;

    if (typeof fallback === 'function') {
      return fallback({ error, reset: this.reset });
    }

    if (fallback !== undefined) {
      return fallback;
    }

    if (mode === 'lobby') {
      return <LobbyAutoRecoveryView onRetry={this.reset} />;
    }

    const defaultTitle =
      mode === 'widget' ? 'Không thể hiển thị tiện ích đặt lịch' : 'Đã xảy ra sự cố hiển thị';
    const defaultDescription =
      mode === 'widget'
        ? 'Tiện ích đặt lịch gặp lỗi tạm thời. Bạn có thể thử tải lại ngay trong khung này.'
        : 'Một phần giao diện vừa gặp sự cố. Bạn có thể thử tải lại mà không cần rời khỏi trang.';

    return (
      <RouteRecoveryView
        mode={mode}
        contained={contained}
        title={title ?? defaultTitle}
        description={description ?? defaultDescription}
        alertTitle={alertTitle}
        alertMessage={alertMessage}
        retryLabel={retryLabel}
        onRetry={this.reset}
        primaryAction={primaryAction}
        secondaryAction={secondaryAction}
      />
    );
  }
}
