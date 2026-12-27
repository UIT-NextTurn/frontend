'use client';

import { createContext, useContext, type ReactNode } from 'react';

export const PortalContainerContext = createContext<HTMLElement | null | undefined>(undefined);

export interface PortalContainerProviderProps {
  container: HTMLElement | null;
  children: ReactNode;
}

/**
 * Provides an optional scoped portal container to UI primitives (such as
 * `DialogContent`) so portaled overlays inherit scoped CSS custom properties
 * from their theme boundary instead of mounting directly under `document.body`.
 */
export function PortalContainerProvider({ container, children }: PortalContainerProviderProps) {
  return (
    <PortalContainerContext.Provider value={container}>{children}</PortalContainerContext.Provider>
  );
}

/**
 * Returns the nearest scoped portal container element, or `null` when outside a
 * `PortalContainerProvider` or before the host element ref has mounted.
 */
export function usePortalContainer(): HTMLElement | null {
  return useContext(PortalContainerContext) ?? null;
}

/**
 * Returns `true` when rendered inside an ancestor `PortalContainerProvider`,
 * even on the initial render pass before the host callback ref attaches.
 */
export function useHasPortalContainerScope(): boolean {
  return useContext(PortalContainerContext) !== undefined;
}
