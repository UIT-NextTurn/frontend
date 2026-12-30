import { ListOrdered } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { computePortalDestination } from '@/features/auth/auth-session.schema';
import { TenantSelectionForm } from '@/features/auth/tenant-selection-form';
import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  extractTenantCodeFromPath,
  resolvePostLoginDestination,
  sanitizeNextPath,
} from '@/lib/auth/login-redirect';
import { getServerAuthCookies, getServerSession } from '@/lib/auth/session-cookies';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Đăng nhập nhân sự',
};

const railLinkClassName =
  'inline-flex min-h-[44px] w-full items-center rounded-nt-control border border-nt-paper/50 px-4 text-sm font-semibold text-nt-paper transition-colors duration-150 hover:bg-nt-paper/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-paper motion-reduce:transition-none';

export interface LoginPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function readFirstSearchParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return undefined;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = searchParams ? await searchParams : {};
  const rawReason = readFirstSearchParam(params.reason);
  const reason = rawReason === 'expired' || rawReason === 'unavailable' ? rawReason : undefined;
  const isUnavailable = reason === 'unavailable';
  const safeNext = sanitizeNextPath(readFirstSearchParam(params.next));
  const rawTenantCode = readFirstSearchParam(params.tenantCode);
  const parsedTenantCode = rawTenantCode ? tenantCodeSchema.safeParse(rawTenantCode) : null;
  const initialTenantCode = parsedTenantCode?.success
    ? parsedTenantCode.data
    : (extractTenantCodeFromPath(safeNext) ?? undefined);

  const { refreshToken, session: staleSession } = await getServerAuthCookies();
  const canRetryResume = Boolean(refreshToken);

  if (reason !== 'expired' && !isUnavailable) {
    const session = await getServerSession();
    if (session) {
      const destination =
        resolvePostLoginDestination(session.primaryRole, session.tenantCode, safeNext) ??
        computePortalDestination(session.primaryRole, session.tenantCode);
      if (destination) {
        redirect(destination);
      }
    }

    if (refreshToken && staleSession) {
      const destination =
        resolvePostLoginDestination(staleSession.primaryRole, staleSession.tenantCode, safeNext) ??
        computePortalDestination(staleSession.primaryRole, staleSession.tenantCode);
      if (destination) {
        redirect(`/api/auth/resume?next=${encodeURIComponent(destination)}`);
      }
    }
  }

  return (
    <main className="min-h-screen bg-nt-paper lg:grid lg:grid-cols-[420px_minmax(0,1fr)]">
      <aside
        aria-label="Cổng nhân sự NextTurn"
        className="w-full bg-nt-rail-tenant px-5 py-8 text-nt-paper lg:flex lg:w-[420px] lg:shrink-0 lg:flex-col lg:justify-between lg:px-10 lg:py-12"
      >
        <div className="space-y-6">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-nt-control bg-nt-brand text-nt-on-brand"
            >
              <ListOrdered className="h-5 w-5" strokeWidth={1.5} />
            </span>
            <span className="text-sm font-bold tracking-tight">NextTurn</span>
          </div>

          <div className="space-y-2">
            <p className="text-2xl font-bold leading-[1.28]">Dành cho nhân sự cơ sở</p>
            <p className="text-sm leading-[1.55] text-nt-paper/75">
              Quản trị viên cơ sở và Nhân viên quầy đăng nhập bằng mã cơ sở do nền tảng cấp.
            </p>
          </div>

          <ul className="space-y-3 text-sm leading-[1.55]">
            <li className="space-y-1">
              <span className="block font-semibold">Quản trị viên cơ sở</span>
              <span className="block text-nt-paper/75">
                Quản lý dịch vụ, nhân sự và lịch làm việc của cơ sở.
              </span>
            </li>
            <li className="space-y-1">
              <span className="block font-semibold">Nhân viên quầy</span>
              <span className="block text-nt-paper/75">
                Tiếp đón khách, cấp số và gọi số tại quầy phục vụ.
              </span>
            </li>
          </ul>
        </div>

        <div className="mt-8 space-y-4 lg:mt-0">
          <div className="space-y-2">
            <p className="text-xs text-nt-paper/70">Chưa có cơ sở trên nền tảng?</p>
            <Link href="/register" className={railLinkClassName}>
              Đăng ký cơ sở
            </Link>
          </div>
          <div className="space-y-2">
            <p className="text-xs text-nt-paper/70">Bạn là Quản trị viên nền tảng?</p>
            <Link href="/admin/login" className={railLinkClassName}>
              Đăng nhập nền tảng
            </Link>
          </div>
        </div>
      </aside>

      <section
        aria-label="Khu vực xác minh"
        className="flex items-center justify-center bg-nt-paper px-4 py-10 sm:px-6 lg:min-h-screen lg:px-10"
      >
        <TenantSelectionForm
          initialTenantCode={initialTenantCode}
          reason={reason}
          nextPath={safeNext ?? undefined}
          canRetryResume={canRetryResume}
        />
      </section>
    </main>
  );
}
