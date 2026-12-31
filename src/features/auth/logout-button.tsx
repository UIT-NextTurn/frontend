'use client';

import { LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { Button, type ButtonProps } from '@/components/ui/button';

export interface LogoutButtonProps {
  variant?: ButtonProps['variant'];
  focusTone?: ButtonProps['focusTone'];
  className?: string;
  redirectTo?: string;
}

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
    let targetUrl = redirectTo;
    const allowedRedirectPath = redirectTo === '/admin/login' ? '/admin/login' : '/login';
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
        data?: { ssoLogoutUrl?: unknown };
      } | null;
      const ssoLogoutUrl = payload?.data?.ssoLogoutUrl;
      if (
        typeof ssoLogoutUrl === 'string' &&
        (ssoLogoutUrl.startsWith('http://') || ssoLogoutUrl.startsWith('https://'))
      ) {
        targetUrl = ssoLogoutUrl;
      }
    } catch {
      // Navigate back to login even if the client logout request is interrupted.
    } finally {
      if (typeof window !== 'undefined' && !window.navigator.userAgent.includes('jsdom')) {
        window.location.assign(targetUrl);
      } else {
        router.replace(redirectTo);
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
