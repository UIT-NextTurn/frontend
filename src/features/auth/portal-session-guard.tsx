'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { PortalSessionExpiredCard } from '@/features/auth/portal-session-expired-card';

type SessionExpiredListener = () => void;

const sessionExpiredListeners = new Set<SessionExpiredListener>();

/**
 * Broadcasts an unrecoverable HTTP 401 session expiry to any mounted
 * `PortalSessionGuard` so background polling pauses and the context-preserving
 * recovery card is shown immediately.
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
 * Renders `PortalSessionExpiredCard` in place of portal children whenever the
 * surrounding `PortalSessionGuardProvider` is in the expired state, unmounting
 * child views so all screen-level polling pauses automatically.
 */
export function PortalSessionGuardContent({
  portal,
  tenantCode,
  testId = 'portal-session-expired-card',
  allowRetry = false,
  children,
}: PortalSessionGuardContentProps) {
  const { isSessionExpired, clearSessionExpired } = usePortalSessionGuard();

  if (isSessionExpired) {
    return (
      <PortalSessionExpiredCard
        portal={portal}
        tenantCode={tenantCode}
        testId={testId}
        onRetry={allowRetry ? clearSessionExpired : undefined}
      />
    );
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
