'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { buildLoginRedirectUrl } from '@/lib/auth/login-redirect';

type SessionExpiredListener = () => void;

const sessionExpiredListeners = new Set<SessionExpiredListener>();

export const portalSessionNavigator = {
  assign(url: string): void {
    if (typeof window !== 'undefined') {
      window.location.assign(url);
    }
  },
};

function useSafePathname(): string {
  if (typeof usePathname !== 'function') {
    return '';
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePathname() ?? '';
}

/**
 * Broadcasts an unrecoverable HTTP 401 session expiry to any mounted
 * `PortalSessionGuard` so background polling pauses and the browser navigates
 * directly to the context-preserving login route.
 */
export function notifyPortalSessionExpired(): void {
  sessionExpiredListeners.forEach((listener) => {
    listener();
  });
}

function subscribePortalSessionExpired(listener: SessionExpiredListener): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

export interface PortalSessionGuardContextValue {
  isSessionExpired: boolean;
  markSessionExpired: () => void;
  clearSessionExpired: () => void;
}

const DEFAULT_CONTEXT: PortalSessionGuardContextValue = {
  isSessionExpired: false,
  markSessionExpired: () => {
    notifyPortalSessionExpired();
  },
  clearSessionExpired: () => {},
};

const PortalSessionGuardContext = createContext<PortalSessionGuardContextValue>(DEFAULT_CONTEXT);

export function usePortalSessionGuard(): PortalSessionGuardContextValue {
  return useContext(PortalSessionGuardContext);
}

export interface PortalSessionGuardProviderProps {
  children: ReactNode;
}

/**
 * Provides shared session-expired state to portal shells (`TenantAdminShell`,
 * `PlatformGovernanceShell`, `CounterShell`) and their nested screens.
 */
export function PortalSessionGuardProvider({ children }: PortalSessionGuardProviderProps) {
  const [isSessionExpired, setIsSessionExpired] = useState(false);

  const markSessionExpired = useCallback(() => {
    setIsSessionExpired(true);
  }, []);

  const clearSessionExpired = useCallback(() => {
    setIsSessionExpired(false);
  }, []);

  useEffect(() => subscribePortalSessionExpired(markSessionExpired), [markSessionExpired]);

  const value = useMemo(
    () => ({
      isSessionExpired,
      markSessionExpired,
      clearSessionExpired,
    }),
    [clearSessionExpired, isSessionExpired, markSessionExpired]
  );

  return (
    <PortalSessionGuardContext.Provider value={value}>
      {children}
    </PortalSessionGuardContext.Provider>
  );
}

export interface PortalSessionGuardContentProps {
  portal: 'tenant' | 'admin';
  tenantCode?: string | null;
  testId?: string;
  allowRetry?: boolean;
  children: ReactNode;
}

/**
 * Unmounts portal children whenever the surrounding `PortalSessionGuardProvider`
 * enters the expired state (pausing all screen-level polling/queries) and
 * triggers a single client navigation directly to `/login` or `/admin/login`.
 */
export function PortalSessionGuardContent({
  portal,
  tenantCode,
  children,
}: PortalSessionGuardContentProps) {
  const { isSessionExpired } = usePortalSessionGuard();
  const pathname = useSafePathname();
  const hasRedirectedRef = useRef(false);

  useEffect(() => {
    if (!isSessionExpired) {
      hasRedirectedRef.current = false;
      return;
    }

    if (hasRedirectedRef.current) {
      return;
    }
    hasRedirectedRef.current = true;

    const search = typeof window !== 'undefined' ? window.location.search : '';
    const activeRoute = pathname ? `${pathname}${search}` : null;
    const loginUrl = buildLoginRedirectUrl({
      portal,
      reason: 'expired',
      tenantCode: portal === 'tenant' ? tenantCode : undefined,
      nextPath: activeRoute,
    });

    portalSessionNavigator.assign(loginUrl);
  }, [isSessionExpired, pathname, portal, tenantCode]);

  if (isSessionExpired) {
    return null;
  }

  return <>{children}</>;
}

export interface PortalSessionGuardProps {
  portal: 'tenant' | 'admin';
  tenantCode?: string | null;
  testId?: string;
  allowRetry?: boolean;
  children: ReactNode;
}

/**
 * Convenience wrapper combining `PortalSessionGuardProvider` and
 * `PortalSessionGuardContent`.
 */
export function PortalSessionGuard({
  portal,
  tenantCode,
  testId,
  allowRetry,
  children,
}: PortalSessionGuardProps) {
  return (
    <PortalSessionGuardProvider>
      <PortalSessionGuardContent
        portal={portal}
        tenantCode={tenantCode}
        testId={testId}
        allowRetry={allowRetry}
      >
        {children}
      </PortalSessionGuardContent>
    </PortalSessionGuardProvider>
  );
}
