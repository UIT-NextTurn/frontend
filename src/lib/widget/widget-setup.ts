import 'server-only';

import { headers } from 'next/headers';

import { resolveExpectedOriginFromHeaders } from '@/lib/bff/expected-origin';
import { getWidgetTenantPublicConfig } from '@/lib/widget/widget-config';

const DEFAULT_FALLBACK_ORIGIN = 'http://localhost:3000';

export interface TenantWidgetSetupData {
  tenantSlug: string;
  configured: boolean;
  widgetApiKey: string | null;
  allowedOrigins: string[];
  hasSecret: boolean;
  platformOrigin: string;
  iframeSnippet: string;
}

/**
 * Formats the embeddable `<iframe>` snippet for a Tenant using the resolved Platform origin.
 * Never includes `allow-top-navigation` or secret parameters in the snippet.
 */
export function buildWidgetIframeSnippet(platformOrigin: string, tenantSlug: string): string {
  const widgetSrc = `${platformOrigin}/${encodeURIComponent(tenantSlug)}/widget`;
  return [
    '<iframe',
    '  id="nextturn-widget"',
    '  title="Đặt lịch hẹn trực tuyến"',
    `  src="${widgetSrc}"`,
    '  allow="clipboard-write"',
    '  referrerpolicy="strict-origin-when-cross-origin"',
    '  loading="lazy"',
    '  style="width: 100%; min-height: 680px; border: 0;"',
    '></iframe>',
  ].join('\n');
}

/**
 * Loads non-secret Widget setup metadata and pre-filled `<iframe>` markup for
 * `/<tenantSlug>/tenant/widget`. Never exposes `widgetSecretKey`.
 */
export async function loadTenantWidgetSetup(tenantSlug: string): Promise<TenantWidgetSetupData> {
  const headerStore = await headers();
  const platformOrigin = resolveExpectedOriginFromHeaders(headerStore) ?? DEFAULT_FALLBACK_ORIGIN;
  const publicConfig = getWidgetTenantPublicConfig(tenantSlug);

  return {
    tenantSlug,
    configured: publicConfig.configured,
    widgetApiKey: publicConfig.widgetApiKey,
    allowedOrigins: publicConfig.allowedOrigins,
    hasSecret: publicConfig.hasSecret,
    platformOrigin,
    iframeSnippet: buildWidgetIframeSnippet(platformOrigin, tenantSlug),
  };
}
