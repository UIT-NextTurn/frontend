import { ShieldAlert } from 'lucide-react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface PortalAccessDeniedProps {
  authorizedPortal: string | null;
  message: string;
  theme?: 'operational' | 'platform';
}

/**
 * Displays a Vietnamese access-denied screen linking users back to their own portal.
 */
export function PortalAccessDenied({
  authorizedPortal,
  message,
  theme = 'operational',
}: PortalAccessDeniedProps) {
  const isPlatform = theme === 'platform';

  return (
    <main
      className={cn(
        'flex min-h-screen flex-col items-center justify-center px-4 py-8',
        isPlatform ? 'bg-nt-platform-rail text-nt-on-brand' : 'bg-nt-paper text-nt-ink'
      )}
    >
      <Card
        className={cn(
          'w-full max-w-[460px]',
          isPlatform && 'border-nt-platform-banner bg-nt-platform-surface text-nt-ink'
        )}
      >
        <CardHeader className="space-y-2">
          <span
            className={cn(
              'inline-flex w-fit items-center rounded-nt-control px-2.5 py-1 text-xs font-semibold',
              isPlatform
                ? 'bg-nt-platform-accent-wash text-nt-platform-accent-strong'
                : 'bg-nt-crimson-wash text-nt-crimson-ink'
            )}
          >
            Quyền truy cập
          </span>
          <CardTitle as="h1" className="text-2xl">
            Không có quyền truy cập
          </CardTitle>
          <CardDescription>
            Tài khoản đang đăng nhập không được phép mở trang quản lý này.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">Truy cập bị từ chối</AlertTitle>
            <AlertDescription>{message}</AlertDescription>
          </Alert>
          {authorizedPortal ? (
            <Button
              asChild
              variant={isPlatform ? 'platform' : 'default'}
              size="lg"
              className="w-full"
            >
              <Link href={authorizedPortal}>Quay lại cổng của bạn</Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
