'use client';

import { createContext, useContext, type ComponentProps } from 'react';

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
 */
export function CustomerMainSurface({ as, children, ...props }: CustomerMainSurfaceProps) {
  const { isInsideShell } = useCustomerWebShell();
  const Tag = as ?? (isInsideShell ? 'div' : 'main');

  return (
    <Tag data-tenant-theme={isInsideShell ? undefined : 'customer'} {...props}>
      {children}
    </Tag>
  );
}
