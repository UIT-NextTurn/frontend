'use client';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface WidgetErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Iframe-safe Widget error boundary (`/[tenantSlug]/widget`). Resets the widget
 * tree in place without rendering navigation links that break host embedding.
 */
export default function WidgetError({ reset }: WidgetErrorProps) {
  return (
    <RouteRecoveryView
      mode="widget"
      eyebrow="Tiện ích đặt lịch"
      title="Không thể hiển thị tiện ích đặt lịch"
      description="Đã xảy ra sự cố tạm thời khi tải tiện ích. Bạn có thể thử tải lại ngay tại đây."
      alertTitle="Tải tiện ích không thành công"
      alertMessage="Vui lòng nhấn Thử lại để khôi phục biểu mẫu đặt lịch trong khung này."
      retryLabel="Thử lại"
      onRetry={reset}
    />
  );
}
