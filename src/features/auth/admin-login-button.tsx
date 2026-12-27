import { LogIn, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { isAdminRoutePath, sanitizeNextPath } from '@/lib/auth/login-redirect';

export const PLATFORM_ADMIN_LOGIN_PATH = '/api/auth/superadmin/login';

export interface AdminLoginButtonProps {
  mode?: 'initial' | 'retry';
  nextPath?: string;
}

/**
 * Starts the Platform Administrator sign-in flow through the BFF Route Handler so the backend
 * origin stays server-side. The same action doubles as the retry after a transient outage.
 */
export function AdminLoginButton({ mode = 'initial', nextPath }: AdminLoginButtonProps) {
  const isRetry = mode === 'retry';
  const safeNext = sanitizeNextPath(nextPath);
  const href =
    safeNext && isAdminRoutePath(safeNext)
      ? `${PLATFORM_ADMIN_LOGIN_PATH}?next=${encodeURIComponent(safeNext)}`
      : PLATFORM_ADMIN_LOGIN_PATH;

  return (
    <Button asChild variant="platform" size="lg" className="w-full">
      <a href={href}>
        {isRetry ? (
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
        ) : (
          <LogIn className="h-4 w-4" aria-hidden="true" />
        )}
        <span>{isRetry ? 'Thử lại' : 'Đăng nhập'}</span>
      </a>
    </Button>
  );
}
