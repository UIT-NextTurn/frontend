'use client';

import { useParams } from 'next/navigation';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface TenantErrorProps {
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
 * Tenant-level Customer mode error boundary covering `/[tenantSlug]/*` routes
 * that do not define a narrower segment boundary.
 */
export default function TenantError({ reset }: TenantErrorProps) {
  const params = useParams<{ tenantSlug?: string | string[] }>();
  const tenantSlug = resolveTenantSlugParam(params?.tenantSlug);
  const returnHref = tenantSlug ? `/${encodeURIComponent(tenantSlug)}` : '/';
  const returnLabel = tenantSlug ? 'Về trang cơ sở' : 'Về trang chủ';

  return (
    <RouteRecoveryView
      mode="customer"
      eyebrow="Cổng khách hàng"
      title="Không thể mở trang đặt lịch"
      description="Trang bạn đang xem tạm thời gặp sự cố. Bạn có thể thử tải lại hoặc quay về trang chính của cơ sở."
      alertTitle="Tải nội dung không thành công"
      alertMessage="Đã xảy ra lỗi ngoài ý muốn. Nhấn Thử lại để khôi phục thao tác hiện tại."
      retryLabel="Thử lại"
      onRetry={reset}
      primaryAction={{
        href: returnHref,
        label: returnLabel,
      }}
    />
  );
}
