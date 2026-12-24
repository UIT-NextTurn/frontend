'use client';

import { RefreshCw, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export interface CounterSessionExpiredCardProps {
  description?: string;
  onRetry?: () => void;
  testId?: string;
}

const DEFAULT_DESCRIPTION =
  'Không thể tự động làm mới phiên đăng nhập. Vui lòng đăng nhập lại để tiếp tục làm việc.';

/**
 * Displays a Vietnamese session-expired recovery card linking staff directly
 * to `/login` with an optional manual retry action.
 */
export function CounterSessionExpiredCard({
  description = DEFAULT_DESCRIPTION,
  onRetry,
  testId = 'counter-session-expired-card',
}: CounterSessionExpiredCardProps) {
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
            <Button asChild size="lg" className="flex-1">
              <Link href="/login">Đăng nhập lại</Link>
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
