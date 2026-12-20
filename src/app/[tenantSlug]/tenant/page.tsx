import type { Metadata } from 'next';
import Link from 'next/link';

import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';

export const metadata: Metadata = {
  title: 'Quản trị viên cơ sở — NextTurn',
};

export interface TenantRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Operational overview placeholder for `/<tenantSlug>/tenant` until TRK-08B live
 * analytics and command overview ship. Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantAdminPage({ params }: TenantRouteProps) {
  const { tenantSlug } = await params;
  const { session } = await getServerAuthCookies();
  const tenantCode = session?.tenantCode ?? tenantSlug;
  const fullName = session?.fullName ?? '';
  const email = session?.email ?? '';
  const base = `/${encodeURIComponent(tenantSlug)}/tenant`;

  const quickLinks = [
    {
      href: `${base}/services`,
      title: 'Danh mục dịch vụ',
      description: 'Quản lý dịch vụ, thời lượng chuẩn, đơn giá và trạng thái hoạt động.',
    },
    {
      href: `${base}/staff`,
      title: 'Nhân sự',
      description: 'Quản lý tài khoản cơ sở, điểm phục vụ và phân công dịch vụ.',
    },
    {
      href: `${base}/schedule`,
      title: 'Lịch ca làm việc',
      description: 'Lập lịch ca theo điểm phục vụ hoặc dịch vụ và cấu hình chính sách đặt hẹn.',
    },
    {
      href: `${base}/reception-points`,
      title: 'Điểm tiếp đón',
      description: 'Tạo điểm tiếp đón, xem mã QR động hoặc in mã QR tĩnh tại quầy.',
    },
    {
      href: `${base}/widget`,
      title: 'Tích hợp Widget',
      description: 'Xem cấu hình nhúng tiện ích đặt lịch vào trang web cơ sở.',
    },
    {
      href: `${base}/sso`,
      title: 'Đăng nhập doanh nghiệp',
      description: 'Cấu hình nhà cung cấp danh tính cho nhân sự đăng nhập tập trung.',
    },
  ];

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1120px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2.5 py-0.5 text-xs font-semibold text-nt-brand">
                Quản trị viên cơ sở
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-0.5 font-mono text-xs text-nt-ink-muted">
                <span>Mã cơ sở:</span>
                <strong className="font-semibold text-nt-ink">{tenantCode}</strong>
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">Tổng quan cơ sở</h1>
          </div>

          {(fullName || email) && (
            <div className="text-right text-xs text-nt-ink-muted">
              {fullName && <p className="font-semibold text-nt-ink">{fullName}</p>}
              {email && <p className="font-mono">{email}</p>}
            </div>
          )}
        </header>

        <ArchitecturalPane>
          <ArchitecturalPaneHeader>
            <ArchitecturalPaneTitle>Điều hướng nhanh tài nguyên và cấu hình</ArchitecturalPaneTitle>
            <ArchitecturalPaneDescription>
              Bảng theo dõi vận hành trực tiếp sẽ được bổ sung trong giai đoạn tiếp theo. Chọn một
              phân hệ bên dưới để thiết lập cơ sở.
            </ArchitecturalPaneDescription>
          </ArchitecturalPaneHeader>
          <ArchitecturalPaneContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {quickLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex flex-col justify-between rounded-nt-control border border-nt-rule bg-nt-paper p-4 transition-colors hover:border-nt-brand-border hover:bg-nt-brand-wash/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-nt-ink group-hover:text-nt-brand">
                      {item.title}
                    </p>
                    <p className="text-xs leading-relaxed text-nt-ink-muted">{item.description}</p>
                  </div>
                </Link>
              ))}
            </div>
          </ArchitecturalPaneContent>
        </ArchitecturalPane>
      </div>
    </main>
  );
}
