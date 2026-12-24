'use client';

import { useRef } from 'react';

/**
 * Captures the active element right before a Radix modal/drawer/alertdialog
 * moves focus on open, and restores focus to it on close when no custom
 * `onCloseAutoFocus` handler prevented default.
 *
 * Works for both `<Trigger>`-bound and controlled (`open={state}`) overlays.
 */
export function useRestoreFocusOnClose({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: {
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const handleOpenAutoFocus = (event: Event) => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      previousFocusRef.current = active;
    } else {
      previousFocusRef.current = null;
    }
    onOpenAutoFocus?.(event);
  };

  const handleCloseAutoFocus = (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) {
      return;
    }
    const target = previousFocusRef.current;
    previousFocusRef.current = null;
    if (target?.isConnected) {
      event.preventDefault();
      target.focus();
    }
  };

  return {
    handleOpenAutoFocus,
    handleCloseAutoFocus,
  };
}
