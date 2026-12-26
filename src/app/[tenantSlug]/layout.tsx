import type { CSSProperties, ReactNode } from 'react';

import { resolveTenantBranding } from '@/lib/tenant/branding';

interface TenantBrandStyle extends CSSProperties {
  '--nt-tenant-brand': string;
  '--nt-tenant-brand-contrast': string;
  '--nt-tenant-brand-ink': string;
  '--nt-tenant-brand-border': string;
  '--nt-tenant-focus-ring': string;
}

export interface TenantLayoutProps {
  children: ReactNode;
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Shared Tenant route wrapper. It injects the white-label brand pair and
 * surface-tested ink/border/focus tokens as inline custom properties so only
 * Customer mode surfaces and the Tenant header strip consume them; Operational,
 * Lobby Display, and Platform Governance palettes keep their fixed global tokens.
 */
export default async function TenantLayout({ children, params }: TenantLayoutProps) {
  const { tenantSlug } = await params;
  const branding = resolveTenantBranding(tenantSlug);
  const brandStyle: TenantBrandStyle = {
    '--nt-tenant-brand': branding.brand,
    '--nt-tenant-brand-contrast': branding.contrast,
    '--nt-tenant-brand-ink': branding.brandInk,
    '--nt-tenant-brand-border': branding.brandBorder,
    '--nt-tenant-focus-ring': branding.focusRing,
  };

  return (
    <div data-tenant-slug={tenantSlug} style={brandStyle}>
      {children}
    </div>
  );
}
