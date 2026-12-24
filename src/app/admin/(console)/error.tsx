'use client';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface AdminConsoleErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Platform Governance segment error boundary contained inside
 * `PlatformGovernanceShell`.
 */
export default function AdminConsoleError({ reset }: AdminConsoleErrorProps) {
  return (
    <RouteRecoveryView
      mode="platform"
      contained
      eyebrow="Quản trị nền tảng"
      title="Không thể tải phân hệ quản trị"
      description="Phân hệ hiện tại vừa gặp lỗi hiển thị. Thanh điều hướng quản trị vẫn hoạt động bình thường."
      alertTitle="Sự cố tải dữ liệu quản trị"
      alertMessage="Bạn có thể thử tải lại phân hệ này hoặc quay về trang tổng quan Quản trị nền tảng."
      retryLabel="Thử lại"
      onRetry={reset}
      primaryAction={{
        href: '/admin',
        label: 'Về tổng quan nền tảng',
      }}
    />
  );
}
