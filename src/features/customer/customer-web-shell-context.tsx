'use client';

import { createContext, useContext, useState, type ComponentProps } from 'react';

import {
  PortalContainerProvider,
  useHasPortalContainerScope,
} from '@/components/ui/portal-container-context';

export interface CustomerWebShellContextValue {
  /** True when rendered inside `CustomerWebShell` in web mode (`<main id="main-content">`). */
  isInsideShell: boolean;
}

export const CustomerWebShellContext = createContext<CustomerWebShellContextValue>({
  isInsideShell: false,
});

export function useCustomerWebShell(): CustomerWebShellContextValue {
  return useContext(CustomerWebShellContext);
}

export type CustomerMainSurfaceProps = ComponentProps<'div'> & {
  /**
   * Override automatic landmark detection. When omitted, renders `<div>` inside
   * `CustomerWebShell` (avoiding nested `<main>`) and `<main>` for standalone
   * or widget renders.
   */
  as?: 'main' | 'div';
};

/**
 * Semantic root wrapper for Customer screens. Automatically avoids rendering a
 * duplicate nested `<main>` when mounted inside `CustomerWebShell`, while
 * preserving a `<main>` landmark for standalone and embedded widget renders.
 * When rendered standalone outside both `CustomerWebShell` and any ancestor
 * `PortalContainerProvider` (such as `WidgetShell`), mounts a dedicated sibling
 * `[data-customer-portal-root]` host inside `[data-tenant-theme="customer"]`.
 */
export function CustomerMainSurface({ as, children, ...props }: CustomerMainSurfaceProps) {
  const { isInsideShell } = useCustomerWebShell();
  const hasPortalScope = useHasPortalContainerScope();
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
  const Tag = as ?? (isInsideShell ? 'div' : 'main');

  if (isInsideShell || hasPortalScope) {
    return (
      <Tag data-tenant-theme={isInsideShell ? undefined : 'customer'} {...props}>
        {children}
      </Tag>
    );
  }

  return (
    <div data-tenant-theme="customer">
      <PortalContainerProvider container={portalContainer}>
        <Tag data-tenant-theme="customer" {...props}>
          {children}
        </Tag>
      </PortalContainerProvider>
      <div data-customer-portal-root="" ref={setPortalContainer} />
    </div>
  );
}
