'use client';

import { CircleExclamationPoint, LoaderCircle, LogOut, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { authUserSummarySchema } from '@/features/auth/auth-session.schema';
import { resolvePostLoginDestination } from '@/lib/auth/login-redirect';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';

const callbackSuccessSchema = z.object({
  success: z.literal(true),
  data: z.object({
    user: authUserSummarySchema,
    redirectPath: z.string().optional(),
  }),
});

const callbackErrorSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
});

const logoutResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    redirectPath: z.string().optional(),
    ssoLogoutUrl: z.string().optional(),
  }),
});

type LogoutRedirectPath = '/login' | '/admin/login';

const ALLOWED_LOGOUT_REDIRECT_PATHS = new Set<string>(['/login', '/admin/login']);

function toAllowedLogoutRedirectPath(value: unknown): LogoutRedirectPath | null {
  return typeof value === 'string' && ALLOWED_LOGOUT_REDIRECT_PATHS.has(value)
    ? (value as LogoutRedirectPath)
    : null;
}

export interface OidcCallbackClientProps {
  onExternalRedirect?: (url: string) => void;
}

function defaultExternalRedirect(url: string) {
  window.location.assign(url);
}

interface CallbackAlertState {
  title: string;
  message: string;
  retryable?: boolean;
}

interface ScopedExchangeError {
  code: string;
  alert: CallbackAlertState;
}

const fallbackExchangeError: CallbackAlertState = {
  title: 'Xác thực thất bại',
  message: 'Không thể hoàn tất đăng nhập. Vui lòng quay lại và thử lại.',
};

const exchangeErrorCatalog: Record<string, CallbackAlertState> = {
  AUTH_003: {
    title: 'Không tìm thấy cơ sở',
    message:
      'Cơ sở liên kết với tài khoản này không còn tồn tại. Vui lòng liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng.',
  },
  AUTH_004: {
    title: 'Cơ sở chưa sẵn sàng hoạt động',
    message:
      'Cơ sở của bạn hiện chưa ở trạng thái hoạt động. Vui lòng liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng.',
  },
  AUTH_005: {
    title: 'Mã xác thực đã hết hạn',
    message: 'Phiên đăng nhập đã hết hạn hoặc đã được sử dụng. Vui lòng quay lại và đăng nhập lại.',
  },
  AUTH_006: {
    title: 'Phiên xác thực đã hết hạn',
    message: 'Phiên đăng nhập đã hết hạn. Vui lòng quay lại và đăng nhập lại.',
  },
  AUTH_007: {
    title: 'Phiên xác thực không hợp lệ',
    message: 'Không thể xác minh phiên đăng nhập. Vui lòng quay lại và đăng nhập lại.',
  },
  AUTH_008: {
    title: 'Phiên đăng nhập đã hết hạn',
    message: 'Phiên đăng nhập đã hết hạn hoặc đã bị thu hồi. Vui lòng quay lại và đăng nhập lại.',
  },
  AUTH_010: {
    title: 'Tài khoản không có quyền truy cập',
    message:
      'Tài khoản khách hàng không thể đăng nhập vào cổng quản lý nhân sự. Cổng này dành cho Quản trị viên cơ sở, Nhân viên quầy và Quản trị viên nền tảng.',
  },
  AUTH_011: {
    title: 'Dịch vụ đăng nhập tạm gián đoạn',
    message: 'Nền tảng đăng nhập đang tạm thời gián đoạn. Vui lòng thử lại sau ít phút.',
    retryable: true,
  },
  AUTH_012: {
    title: 'Không thể xác định cổng làm việc',
    message: 'Tài khoản chưa được gán vai trò hoặc cơ sở phù hợp. Vui lòng quay lại và thử lại.',
  },
};

function resolveExchangeErrorState(errorCode: string | undefined): CallbackAlertState {
  return (errorCode ? exchangeErrorCatalog[errorCode] : undefined) ?? fallbackExchangeError;
}

function resolveQueryRecoveryState(oauthError: string, code: string): CallbackAlertState | null {
  if (oauthError) {
    if (oauthError === 'access_denied') {
      return {
        title: 'Bạn đã hủy đăng nhập',
        message: 'Bạn đã hủy quá trình đăng nhập. Vui lòng quay lại và thử đăng nhập lại.',
      };
    }

    return {
      title: 'Đăng nhập chưa hoàn tất',
      message:
        'Dịch vụ xác thực trả về lỗi và không thể hoàn tất phiên làm việc. Vui lòng quay lại và thử lại.',
    };
  }

  if (!code) {
    return {
      title: 'Thiếu mã xác thực',
      message: 'Liên kết xác thực không chứa mã phiên hợp lệ. Vui lòng bắt đầu lại từ đầu.',
    };
  }

  return null;
}

function RecoveryActions({
  onRetry,
  onSignOut,
  isSigningOut,
}: {
  onRetry: (() => void) | null;
  onSignOut: () => void;
  isSigningOut: boolean;
}) {
  return (
    <div className="space-y-3">
      {onRetry ? (
        <Button
          type="button"
          size="lg"
          className="w-full"
          onClick={onRetry}
          disabled={isSigningOut}
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Thử lại</span>
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        size="lg"
        className="w-full"
        onClick={onSignOut}
        disabled={isSigningOut}
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        <span>{isSigningOut ? 'Đang xóa phiên đăng nhập…' : 'Đăng xuất và xóa phiên'}</span>
      </Button>
      <Button asChild variant="secondary" size="lg" className="w-full">
        <Link href="/login">Quay lại chọn cơ sở</Link>
      </Button>
      <p className="text-center text-xs leading-relaxed text-nt-ink-muted">
        <Link
          href="/admin/login"
          className="font-semibold text-nt-brand underline-offset-4 hover:underline"
        >
          Đăng nhập Quản trị viên nền tảng
        </Link>
      </p>
    </div>
  );
}

/**
 * Fallback processing card rendered by the callback page Suspense boundary.
 */
export function CallbackProcessingCard() {
  return (
    <Card className="w-full max-w-[420px]">
      <CardHeader className="space-y-2 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-nt-brand-wash text-nt-brand">
          <LoaderCircle className="h-6 w-6 animate-spin" aria-hidden="true" />
        </div>
        <CardTitle as="h1" className="text-2xl">
          Đang hoàn tất đăng nhập
        </CardTitle>
        <CardDescription>
          Đang xác thực phiên làm việc và chuyển hướng đến cổng phù hợp.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-center">
        <p aria-live="polite" className="text-sm text-nt-ink-muted">
          Vui lòng đợi trong giây lát…
        </p>
      </CardContent>
    </Card>
  );
}

/**
 * Exchanges the OIDC authorization code via BFF POST /api/auth/token once per code and routes
 * strictly by primaryRole and tenantCode.
 */
export function OidcCallbackClient({ onExternalRedirect }: OidcCallbackClientProps = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const oauthError = searchParams.get('error')?.trim() ?? '';
  const code = searchParams.get('code')?.trim() ?? '';
  const queryRecoveryError = resolveQueryRecoveryState(oauthError, code);

  const isMountedRef = useRef(true);
  const startedCodeRef = useRef<string | null>(null);
  const clearedStaleSessionRef = useRef(false);
  const staleSessionRedirectPathRef = useRef<LogoutRedirectPath | null>(null);
  const staleSessionCleanupPromiseRef = useRef<Promise<void> | null>(null);
  const [exchangeError, setExchangeError] = useState<ScopedExchangeError | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  const runExchange = useCallback(
    async (authCode: string) => {
      try {
        const response = await fetch('/api/auth/token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            code: authCode,
            redirectUri: `${window.location.origin}/auth/callback`,
          }),
        });

        const payload: unknown = await response.json().catch(() => null);

        if (!isMountedRef.current || startedCodeRef.current !== authCode) {
          return;
        }

        if (!response.ok) {
          const parsedError = callbackErrorSchema.safeParse(payload);
          setExchangeError({
            code: authCode,
            alert: resolveExchangeErrorState(
              parsedError.success ? parsedError.data.errorCode : undefined
            ),
          });
          return;
        }

        const parsedSuccess = callbackSuccessSchema.safeParse(payload);
        if (!parsedSuccess.success) {
          setExchangeError({
            code: authCode,
            alert: {
              title: 'Xác thực thất bại',
              message: 'Không thể xác định cổng làm việc phù hợp cho tài khoản này.',
            },
          });
          return;
        }

        const { primaryRole, tenantCode } = parsedSuccess.data.data.user;
        const destination = resolvePostLoginDestination(
          primaryRole,
          tenantCode,
          parsedSuccess.data.data.redirectPath
        );
        if (!destination) {
          setExchangeError({
            code: authCode,
            alert: {
              title: 'Xác thực thất bại',
              message: 'Không thể xác định cổng làm việc phù hợp cho tài khoản này.',
            },
          });
          return;
        }

        setExchangeError(null);
        router.replace(destination);
      } catch {
        if (isMountedRef.current && startedCodeRef.current === authCode) {
          setExchangeError({
            code: authCode,
            alert: {
              title: 'Lỗi kết nối xác thực',
              message: 'Không thể kết nối đến nền tảng xác thực. Vui lòng thử lại.',
              retryable: true,
            },
          });
        }
      }
    },
    [router]
  );

  useEffect(() => {
    isMountedRef.current = true;

    async function clearStaleSession() {
      try {
        const response = await fetch('/api/auth/logout', { method: 'POST' });
        const payload: unknown = await response.json().catch(() => null);
        const parsed = logoutResponseSchema.safeParse(payload);
        if (parsed.success) {
          const allowedPath = toAllowedLogoutRedirectPath(parsed.data.data.redirectPath);
          if (allowedPath) {
            staleSessionRedirectPathRef.current = allowedPath;
          }
        }
      } catch {
        // Ignore cleanup failures so the Vietnamese recovery card renders without interruption.
      }
    }

    if (oauthError || !code) {
      if (!clearedStaleSessionRef.current) {
        clearedStaleSessionRef.current = true;
        staleSessionCleanupPromiseRef.current = clearStaleSession();
      }

      return () => {
        isMountedRef.current = false;
      };
    }

    clearedStaleSessionRef.current = false;
    staleSessionRedirectPathRef.current = null;
    staleSessionCleanupPromiseRef.current = null;

    if (startedCodeRef.current === code) {
      return () => {
        isMountedRef.current = false;
      };
    }

    startedCodeRef.current = code;
    setExchangeError(null);
    void runExchange(code);

    return () => {
      isMountedRef.current = false;
    };
  }, [code, oauthError, runExchange]);

  const activeError =
    queryRecoveryError ?? (exchangeError?.code === code ? exchangeError.alert : null);

  const handleRetry = useCallback(() => {
    if (!code) {
      return;
    }

    setExchangeError(null);
    void runExchange(code);
  }, [code, runExchange]);

  const handleSignOut = useCallback(async () => {
    setIsSigningOut(true);
    if (staleSessionCleanupPromiseRef.current) {
      await staleSessionCleanupPromiseRef.current;
    }
    const capturedRedirectPath = staleSessionRedirectPathRef.current;
    let redirectPath: LogoutRedirectPath = capturedRedirectPath ?? '/login';
    let ssoLogoutUrl: string | null = null;
    try {
      const response = await fetch(
        '/api/auth/logout',
        capturedRedirectPath
          ? {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ redirectPath: capturedRedirectPath }),
            }
          : { method: 'POST' }
      );
      const payload: unknown = await response.json().catch(() => null);
      const parsed = logoutResponseSchema.safeParse(payload);
      if (parsed.success) {
        if (parsed.data.data.ssoLogoutUrl && isSafeHttpUrl(parsed.data.data.ssoLogoutUrl)) {
          ssoLogoutUrl = parsed.data.data.ssoLogoutUrl;
        }

        const responseRedirectPath = toAllowedLogoutRedirectPath(parsed.data.data.redirectPath);
        if (responseRedirectPath && (!capturedRedirectPath || responseRedirectPath !== '/login')) {
          redirectPath = responseRedirectPath;
        }
      }
    } catch {
      // Proceed to redirectPath even if logout request fails.
    }

    try {
      window.sessionStorage.clear();
    } catch {
      // Ignore storage access errors.
    }

    if (ssoLogoutUrl) {
      (onExternalRedirect ?? defaultExternalRedirect)(ssoLogoutUrl);
      return;
    }

    router.replace(redirectPath);
  }, [onExternalRedirect, router]);

  if (activeError) {
    return (
      <Card className="w-full max-w-[420px]">
        <CardHeader className="space-y-2">
          <CardTitle as="h1" className="text-2xl">
            Không thể hoàn tất đăng nhập
          </CardTitle>
          <CardDescription>Quá trình xác thực tài khoản chưa thể tiếp tục.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <CircleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">{activeError.title}</AlertTitle>
            <AlertDescription>{activeError.message}</AlertDescription>
          </Alert>
          <RecoveryActions
            onRetry={activeError.retryable && !queryRecoveryError ? handleRetry : null}
            onSignOut={() => {
              void handleSignOut();
            }}
            isSigningOut={isSigningOut}
          />
        </CardContent>
      </Card>
    );
  }

  return <CallbackProcessingCard />;
}
