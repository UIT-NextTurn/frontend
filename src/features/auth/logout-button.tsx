'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export interface LogoutButtonProps {
  variant?: ButtonProps['variant'];
  focusTone?: ButtonProps['focusTone'];
  className?: string;
  redirectTo?: string;
}

export const logoutNavigator = {
  assign(url: string): void {
    if (typeof window !== 'undefined') {
      window.location.assign(url);
    }
  },
};

/**
 * Terminates the active session via BFF POST /api/auth/logout and returns to the entry surface.
 */
export function LogoutButton({
  variant = 'secondary',
  focusTone,
  className,
  redirectTo = '/login',
}: LogoutButtonProps) {
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  async function handleLogout() {
    setIsLoggingOut(true);
    const allowedRedirectPath = redirectTo === '/admin/login' ? '/admin/login' : '/login';
    let targetUrl = allowedRedirectPath;
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ redirectPath: allowedRedirectPath }),
      });
      const payload = (await response.json().catch(() => null)) as {
        data?: { ssoLogoutUrl?: unknown; redirectPath?: unknown };
      } | null;
      const serverRedirectPath = payload?.data?.redirectPath;
      if (serverRedirectPath === '/admin/login' || serverRedirectPath === '/login') {
        targetUrl = serverRedirectPath;
      }
      const ssoLogoutUrl = payload?.data?.ssoLogoutUrl;
      if (typeof ssoLogoutUrl === 'string' && isSafeHttpUrl(ssoLogoutUrl)) {
        targetUrl = ssoLogoutUrl;
      }
    } catch {
      // Navigate back to login even if the client logout request is interrupted.
    } finally {
      if (typeof window !== 'undefined' && !window.navigator.userAgent.includes('jsdom')) {
        logoutNavigator.assign(targetUrl);
      } else {
        router.replace(targetUrl);
        router.refresh();
      }
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      focusTone={focusTone}
      className={className}
      disabled={isLoggingOut}
      onClick={handleLogout}
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      <span>{isLoggingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}</span>
    </Button>
  );
}
