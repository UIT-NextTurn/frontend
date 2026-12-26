'use client';

import { Component, type ReactNode } from 'react';

import { LobbyAutoRecoveryView } from '@/components/ui/lobby-auto-recovery-view';
import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export type ErrorBoundaryMode = 'lobby' | 'widget';

export interface ErrorBoundaryProps {
  children: ReactNode;
  mode: ErrorBoundaryMode;
}

interface ErrorBoundaryState {
  error: Error | null;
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

  private readonly reset = (): void => {
    this.setState({ error: null });
  };

  public override render(): ReactNode {
    if (this.state.error === null) {
      return this.props.children;
    }

    if (this.props.mode === 'lobby') {
      return <LobbyAutoRecoveryView onRetry={this.reset} />;
    }

    return (
      <RouteRecoveryView
        mode="widget"
        contained
        title="Không thể hiển thị tiện ích đặt lịch"
        description="Tiện ích đặt lịch gặp lỗi tạm thời. Bạn có thể thử tải lại ngay trong khung này."
        onRetry={this.reset}
      />
    );
  }
}
