'use client';

import { useParams } from 'next/navigation';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export interface TenantAdminErrorProps {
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
 * Operational segment error boundary contained inside `TenantAdminShell` so
 * tenant administrators keep their workspace navigation when a view throws.
 */
export default function TenantAdminError({ reset }: TenantAdminErrorProps) {
  const params = useParams<{ tenantSlug?: string | string[] }>();
  const tenantSlug = resolveTenantSlugParam(params?.tenantSlug);
  const tenantAdminHref = tenantSlug ? `/${encodeURIComponent(tenantSlug)}/tenant` : '/';

  return (
    <RouteRecoveryView
      mode="operational"
      contained
      eyebrow="Quản trị cơ sở"
      title="Không thể tải trang quản trị cơ sở"
      description="Mục đang mở vừa gặp lỗi hiển thị. Bạn có thể thử tải lại hoặc chọn mục khác trên thanh điều hướng."
      alertTitle="Sự cố hiển thị dữ liệu"
      alertMessage="Nhấn Thử lại để tải lại màn hình quản trị mà không mất phiên đăng nhập."
      retryLabel="Thử lại"
      onRetry={reset}
      primaryAction={{
        href: tenantAdminHref,
        label: 'Về tổng quan cơ sở',
      }}
    />
  );
}
