'use client';

import { useParams } from 'next/navigation';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface CounterErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

function resolveTenantSlugParam(raw: string | string[] | undefined): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Standalone operational segment error boundary for `/<tenantSlug>/counter/*`.
 * `CounterLayout` renders a bare fragment without an enclosing `CounterShell`,
 * so `RouteRecoveryView` renders a top-level `main` landmark and `h1` heading.
 */
export default function CounterError({ reset }: CounterErrorProps) {
  const params = useParams<{ tenantSlug?: string | string[] }>();
  const tenantSlug = resolveTenantSlugParam(params?.tenantSlug);
  const counterHref = tenantSlug ? `/${encodeURIComponent(tenantSlug)}/counter` : '/';

  return (
    <RouteRecoveryView
      mode="operational"
      eyebrow="Điều phối quầy"
      title="Màn hình quầy tạm gián đoạn"
      description="Khu vực làm việc vừa gặp sự cố hiển thị. Thanh điều hướng quầy vẫn sẵn sàng để bạn chuyển công cụ hoặc thử lại."
      alertTitle="Không thể hiển thị bảng điều phối"
      alertMessage="Nhấn Thử lại để khôi phục phiên làm việc tại quầy mà không cần đăng nhập lại."
      retryLabel="Thử lại"
      onRetry={reset}
      primaryAction={{
        href: counterHref,
        label: 'Về bảng điều phối quầy',
      }}
    />
  );
}
