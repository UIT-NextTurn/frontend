'use client';

import { RefreshCw, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { buildLoginRedirectUrl, isAdminRoutePath } from '@/lib/auth/login-redirect';

export interface PortalSessionExpiredCardProps {
  portal?: 'tenant' | 'admin';
  tenantCode?: string | null;
  nextPath?: string | null;
  description?: string;
  onRetry?: () => void;
  testId?: string;
}

const DEFAULT_DESCRIPTION =
  'Không thể tự động làm mới phiên đăng nhập. Vui lòng đăng nhập lại để tiếp tục làm việc.';

const subscribeLocation = () => () => {};
const getClientSearch = () => (typeof window !== 'undefined' ? window.location.search : '');
const getServerSearch = () => '';

function useSafePathname(): string {
  if (typeof usePathname !== 'function') {
    return '';
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePathname() ?? '';
}

/**
 * Unified Vietnamese session-expired recovery card shared across Counter Staff,
 * Tenant Administrator, and Platform Governance portals. Preserves `reason=expired`,
 * `tenantCode` (for Tenant routes), and the active route (`next`) on its re-login link.
 */
export function PortalSessionExpiredCard({
  portal,
  tenantCode,
  nextPath,
  description = DEFAULT_DESCRIPTION,
  onRetry,
  testId = 'portal-session-expired-card',
}: PortalSessionExpiredCardProps) {
  const pathname = useSafePathname();
  const search = useSyncExternalStore(subscribeLocation, getClientSearch, getServerSearch);

  const activeRoute = nextPath ?? (pathname ? `${pathname}${search}` : null);
  const resolvedPortal = portal ?? (isAdminRoutePath(activeRoute) ? 'admin' : 'tenant');
  const reloginHref = buildLoginRedirectUrl({
    portal: resolvedPortal,
    reason: 'expired',
    tenantCode: resolvedPortal === 'tenant' ? tenantCode : undefined,
    nextPath: activeRoute,
  });

  return (
    <div data-testid={testId} className="flex w-full flex-1 items-center justify-center px-4 py-8">
      <Card className="w-full max-w-[460px]">
        <CardHeader className="space-y-2">
          <span className="inline-flex w-fit items-center rounded-nt-control bg-nt-crimson-wash px-2.5 py-1 text-xs font-semibold text-nt-crimson-ink">
            Phiên làm việc
          </span>
          <CardTitle className="text-2xl">Phiên làm việc đã hết hạn</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Cần đăng nhập lại</AlertTitle>
            <AlertDescription>
              Phiên đăng nhập của bạn đã hết hạn hoặc bị thu hồi. Nền tảng đã tạm dừng tự động làm
              mới dữ liệu.
            </AlertDescription>
          </Alert>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              asChild
              variant={resolvedPortal === 'admin' ? 'platform' : 'default'}
              size="lg"
              className="flex-1"
            >
              <Link href={reloginHref}>Đăng nhập lại</Link>
            </Button>
            {onRetry ? (
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onRetry}
                className="flex-1 gap-1.5"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                <span>Thử lại</span>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
