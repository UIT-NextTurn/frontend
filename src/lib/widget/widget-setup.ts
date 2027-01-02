import 'server-only';

import { headers } from 'next/headers';

import {
  type TenantWidgetConfig,
  tenantWidgetConfigSchema,
  type WidgetAllowedDomain,
} from '@/features/widget/widget-management.schema';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';
import { resolveOriginFromHeaders } from '@/lib/bff/request-origin';
import { getServerEnv } from '@/lib/env';
import { getWidgetTenantPublicConfig } from '@/lib/widget/widget-config';

const DEFAULT_FALLBACK_ORIGIN = 'http://localhost:3000';

export interface TenantWidgetSetupData {
  tenantSlug: string;
  tenantName?: string;
  configured: boolean;
  widgetApiKey: string | null;
  allowedOrigins: string[];
  domains?: WidgetAllowedDomain[];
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

async function loadTenantAdminWidgetConfig(tenantSlug: string): Promise<TenantWidgetConfig | null> {
  try {
    const { accessToken, session } = await getServerAuthCookies();
    if (
      !accessToken ||
      !session ||
      session.primaryRole !== 'TENANT_ADMIN' ||
      session.tenantCode !== tenantSlug
    ) {
      return null;
    }

    const backendUrl = getServerEnv().backendUrl;
    const response = await fetch(`${backendUrl}/api/v1/tenant/admin/widget`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Tenant-Code': session.tenantCode,
      },
    });
    if (!response.ok) {
      return null;
    }

    const payload: unknown = await response.json();
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('success' in payload) ||
      payload.success !== true ||
      !('data' in payload)
    ) {
      return null;
    }

    const parsed = tenantWidgetConfigSchema.safeParse(payload.data);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Loads non-secret DB-backed Widget setup metadata and pre-filled `<iframe>` markup for
 * `/<tenantSlug>/tenant/widget`, preferring the authenticated Tenant Admin config
 * (including Allowed Origin record IDs) and falling back to the public config endpoint.
 * Never exposes `widgetSecretKey`.
 */
export async function loadTenantWidgetSetup(tenantSlug: string): Promise<TenantWidgetSetupData> {
  const headerStore = await headers();
  const platformOrigin = resolveOriginFromHeaders(headerStore) ?? DEFAULT_FALLBACK_ORIGIN;
  const iframeSnippet = buildWidgetIframeSnippet(platformOrigin, tenantSlug);

  const adminConfig = await loadTenantAdminWidgetConfig(tenantSlug);
  if (adminConfig) {
    return {
      tenantSlug,
      ...(adminConfig.tenantName ? { tenantName: adminConfig.tenantName } : {}),
      configured: adminConfig.configured,
      widgetApiKey: adminConfig.widgetApiKey ?? null,
      allowedOrigins: adminConfig.allowedOrigins,
      domains: adminConfig.domains,
      hasSecret: adminConfig.hasSecret,
      platformOrigin,
      iframeSnippet,
    };
  }

  const publicConfig = await getWidgetTenantPublicConfig(tenantSlug);

  return {
    tenantSlug,
    configured: publicConfig.configured,
    widgetApiKey: publicConfig.widgetApiKey,
    allowedOrigins: publicConfig.allowedOrigins,
    hasSecret: publicConfig.hasSecret,
    platformOrigin,
    iframeSnippet,
  };
}
