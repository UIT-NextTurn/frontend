import {
  CircleExclamationPoint,
  TriangleExclamationPoint,
  CornerDownRight,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminLoginButton } from '@/features/auth/admin-login-button';
import { computePortalDestination } from '@/features/auth/auth-session.schema';
import { PortalAccessDenied } from '@/features/auth/portal-guard-view';
import {
  describeReturnDestination,
  isAdminRoutePath,
  sanitizeNextPath,
} from '@/lib/auth/login-redirect';
import { getServerAuthCookies, getServerSession } from '@/lib/auth/session-cookies';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Đăng nhập Quản trị viên nền tảng',
};

export interface AdminLoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function readFirstParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value[0];
  }
  return undefined;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const params = await searchParams;
  const rawNext = readFirstParam(params.next);
  const safeNext = sanitizeNextPath(rawNext);
  const adminNextPath = safeNext && isAdminRoutePath(safeNext) ? safeNext : null;
  const returnDestinationLabel = describeReturnDestination(adminNextPath);

  const hasOutage = readFirstParam(params.error) === 'outage';
  const rawReason = readFirstParam(params.reason);
  const isSessionExpired = rawReason === 'expired';
  const isUnavailable = rawReason === 'unavailable';
  const resumeHref = `/api/auth/resume?next=${encodeURIComponent(adminNextPath ?? '/admin')}`;

  const { refreshToken, session: staleSession } = await getServerAuthCookies();
  const canRetryResume = Boolean(refreshToken);

  if (!isSessionExpired && !isUnavailable && !hasOutage) {
    const session = await getServerSession();

    if (session?.primaryRole === 'SUPERADMIN') {
      redirect(adminNextPath ?? '/admin');
    }

    if (!session && refreshToken && staleSession?.primaryRole === 'SUPERADMIN') {
      redirect(resumeHref);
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
  }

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
          {isSessionExpired && !hasOutage ? (
            <Alert variant="platformError" data-testid="admin-session-expired-banner">
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h2">Phiên làm việc đã hết hạn</AlertTitle>
              <AlertDescription>
                Phiên đăng nhập trước đó đã hết hạn. Vui lòng đăng nhập lại để tiếp tục công việc.
              </AlertDescription>
            </Alert>
          ) : null}

          {isUnavailable && !hasOutage ? (
            <Alert variant="platformError" data-testid="admin-session-unavailable-banner">
              <CircleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h2">Dịch vụ xác thực tạm thời gián đoạn</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>
                  Không thể làm mới phiên làm việc do nền tảng xác thực đang tạm thời gián đoạn. Vui
                  lòng thử lại sau giây lát hoặc đăng nhập lại bên dưới.
                </p>
                {canRetryResume ? (
                  <Button asChild variant="secondary" size="default" className="w-full">
                    <a href={resumeHref}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      Thử lại / Tiếp tục phiên
                    </a>
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {adminNextPath ? (
            <div
              data-testid="admin-return-route-notice"
              className="flex items-start gap-2.5 rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-xs leading-relaxed text-nt-ink-muted"
            >
              <CornerDownRight
                className="mt-0.5 h-4 w-4 shrink-0 text-nt-ink-muted"
                aria-hidden="true"
              />
              <p className="min-w-0 break-words">
                Sau khi đăng nhập, bạn sẽ quay lại:{' '}
                {returnDestinationLabel ? (
                  <span className="font-semibold text-nt-ink">{returnDestinationLabel}</span>
                ) : null}{' '}
                <span className="inline-block rounded-nt-instrument border border-nt-rule bg-nt-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-nt-platform-accent-strong">
                  {adminNextPath}
                </span>
              </p>
            </div>
          ) : null}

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
              <CircleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h2">Không thể khởi tạo phiên đăng nhập</AlertTitle>
              <AlertDescription>
                Nền tảng đăng nhập đang tạm thời gián đoạn. Vui lòng thử lại.
              </AlertDescription>
            </Alert>
          ) : null}

          <AdminLoginButton
            mode={hasOutage ? 'retry' : 'initial'}
            nextPath={adminNextPath ?? undefined}
          />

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
