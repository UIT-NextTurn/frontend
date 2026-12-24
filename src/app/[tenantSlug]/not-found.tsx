'use client';

import { useParams } from 'next/navigation';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

function resolveTenantSlugParam(raw: string | string[] | undefined): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== 'string') {
    return null;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Tenant-level Customer mode 404 boundary for invalid sub-routes under
 * `/[tenantSlug]/*` or unknown tenant profiles resolved via `notFound()`.
 */
export default function TenantNotFound() {
  const params = useParams<{ tenantSlug?: string | string[] }>();
  const tenantSlug = resolveTenantSlugParam(params?.tenantSlug);
  const tenantHref = tenantSlug ? `/${encodeURIComponent(tenantSlug)}` : null;

  return (
    <RouteRecoveryView
      mode="customer"
      kind="not-found"
      eyebrow="Không tìm thấy"
      title="Không tìm thấy trang của cơ sở"
      description="Đường dẫn bạn truy cập không tồn tại hoặc cơ sở hiện không còn khả dụng."
      alertTitle="Đường dẫn không hợp lệ"
      alertMessage="Vui lòng kiểm tra lại liên kết hoặc quay về trang đặt lịch của cơ sở để tiếp tục."
      primaryAction={
        tenantHref
          ? {
              href: tenantHref,
              label: 'Về trang cơ sở',
            }
          : {
              href: '/',
              label: 'Về trang chủ',
            }
      }
      secondaryAction={
        tenantHref
          ? {
              href: '/',
              label: 'Về trang chủ',
            }
          : undefined
      }
    />
  );
}
