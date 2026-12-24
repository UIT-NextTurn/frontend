'use client';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface RootErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Top-level App Router error boundary for root routes (`/`, `/login`,
 * `/register`, `/auth/callback`, `/admin/login`).
 */
export default function RootError({ reset }: RootErrorProps) {
  return (
    <RouteRecoveryView
      mode="operational"
      title="Không thể tải trang này"
      description="Đã xảy ra sự cố tạm thời trong quá trình hiển thị nội dung. Bạn có thể thử lại hoặc quay về trang chủ."
      alertTitle="Tải giao diện không thành công"
      alertMessage="Vui lòng nhấn Thử lại để khôi phục trang, hoặc quay về trang chủ NextTurn."
      retryLabel="Thử lại"
      onRetry={reset}
      primaryAction={{
        href: '/',
        label: 'Về trang chủ',
      }}
    />
  );
}
