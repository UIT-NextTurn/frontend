import { LogIn, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';

export const PLATFORM_ADMIN_LOGIN_PATH = '/api/auth/superadmin/login';

export interface AdminLoginButtonProps {
  mode?: 'initial' | 'retry';
}

/**
 * Starts the Platform Administrator sign-in flow through the BFF Route Handler so the backend
 * origin stays server-side. The same action doubles as the retry after a transient outage.
 */
export function AdminLoginButton({ mode = 'initial' }: AdminLoginButtonProps) {
  const isRetry = mode === 'retry';

  return (
    <Button asChild variant="platform" size="lg" className="w-full">
      <a href={PLATFORM_ADMIN_LOGIN_PATH}>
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
