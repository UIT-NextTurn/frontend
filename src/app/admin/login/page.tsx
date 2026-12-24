import { AlertCircle, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminLoginButton } from '@/features/auth/admin-login-button';
import { computePortalDestination } from '@/features/auth/auth-session.schema';
import { PortalAccessDenied } from '@/features/auth/portal-guard-view';
import { getServerAuthCookies, getServerSession } from '@/lib/auth/session-cookies';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Đăng nhập Quản trị viên nền tảng — NextTurn',
};

export interface AdminLoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const session = await getServerSession();

  if (session?.primaryRole === 'SUPERADMIN') {
    redirect('/admin');
  }

  if (!session) {
    const { refreshToken, session: staleSession } = await getServerAuthCookies();
    if (refreshToken && staleSession?.primaryRole === 'SUPERADMIN') {
      redirect('/api/auth/resume?next=%2Fadmin');
    }
  }

  if (session) {
    const authorizedPortal = computePortalDestination(session.primaryRole, session.tenantCode);
    return (
      <PortalAccessDenied
        authorizedPortal={authorizedPortal}
        message="Cổng Quản trị viên nền tảng chỉ dành cho tài khoản Quản trị viên nền tảng."
        theme="platform"
      />
    );
  }

  const params = await searchParams;
  const hasOutage = params.error === 'outage';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-nt-platform-rail px-4 py-10">
      <Card className="w-full max-w-[440px] overflow-hidden border-nt-platform-banner bg-nt-platform-surface">
        <div className="flex items-center justify-between gap-3 bg-nt-platform-banner px-6 py-4">
          <span className="text-sm font-bold tracking-tight text-nt-on-brand">NextTurn</span>
          <span className="rounded-nt-instrument border border-nt-platform-accent bg-nt-platform-accent-wash px-2.5 py-1 font-mono text-xs font-semibold text-nt-platform-accent-strong">
            Nền tảng
          </span>
        </div>

        <CardHeader className="space-y-3 pt-6">
          <span className="inline-flex w-fit items-center rounded-nt-control bg-nt-platform-accent-wash px-3 py-1 text-xs font-semibold text-nt-platform-accent-strong">
            Quản trị viên nền tảng
          </span>
          <CardTitle as="h1" className="text-[22px] leading-[1.28]">
            Đăng nhập cổng nền tảng
          </CardTitle>
          <CardDescription>
            Cổng điều hành dành riêng cho Quản trị viên nền tảng của NextTurn.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5">
          <Alert
            role="note"
            className="border-nt-platform-accent bg-nt-platform-accent-wash text-nt-platform-accent-strong [&>svg]:text-nt-platform-accent"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">Phạm vi truy cập</AlertTitle>
            <AlertDescription>
              Chỉ tài khoản Quản trị viên nền tảng được phép đăng nhập tại đây. Phiên làm việc áp
              dụng cho toàn nền tảng và không gắn với một cơ sở cụ thể.
            </AlertDescription>
          </Alert>

          {hasOutage ? (
            <Alert variant="platformError">
              <AlertCircle className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h2">Không thể khởi tạo phiên đăng nhập</AlertTitle>
              <AlertDescription>
                Nền tảng đăng nhập đang tạm thời gián đoạn. Vui lòng thử lại.
              </AlertDescription>
            </Alert>
          ) : null}

          <AdminLoginButton mode={hasOutage ? 'retry' : 'initial'} />

          <p className="text-center text-xs leading-relaxed text-nt-ink-muted">
            Bạn là Quản trị viên cơ sở hoặc Nhân viên quầy?{' '}
            <Link
              href="/login"
              className="font-semibold text-nt-platform-accent underline underline-offset-4"
            >
              Đăng nhập tại cổng nhân sự
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
