'use client';

import type { ReactNode } from 'react';

import { useCustomerWebShell } from '@/features/customer/customer-web-shell-context';
import { cn } from '@/lib/utils';

export interface CustomerPageHeaderProps {
  tenantName?: string;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  leading?: ReactNode;
  className?: string;
  eyebrowClassName?: string;
  titleClassName?: string;
  descriptionClassName?: string;
}

/**
 * Shared page header for public Customer screens. Automatically suppresses the
 * `tenantName` eyebrow when rendered inside `CustomerWebShell` (where the
 * sticky Tenant header already displays the brand) while keeping it visible in
 * standalone and embedded Widget contexts.
 */
export function CustomerPageHeader({
  tenantName,
  title,
  description,
  meta,
  leading,
  className,
  eyebrowClassName,
  titleClassName,
  descriptionClassName,
}: CustomerPageHeaderProps) {
  const { isInsideShell } = useCustomerWebShell();

  return (
    <header className={cn('space-y-1', className)}>
      {leading}
      {!isInsideShell && tenantName ? (
        <p className={cn('text-sm font-semibold text-nt-tenant-brand-ink', eyebrowClassName)}>
          {tenantName}
        </p>
      ) : null}
      <h1 className={cn('text-[22px] font-bold leading-[1.28] text-nt-ink', titleClassName)}>
        {title}
      </h1>
      {meta}
      {description ? (
        <p className={cn('text-sm text-nt-ink-muted', descriptionClassName)}>{description}</p>
      ) : null}
    </header>
  );
}
