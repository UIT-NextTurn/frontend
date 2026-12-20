'use client';

import type { FeedbackTrendAnalytics } from '@/features/tenant-admin/analytics/analytics.schema';
import { FeedbackTab } from '@/features/tenant-admin/analytics/feedback-tab';
import { PerformanceTab } from '@/features/tenant-admin/analytics/performance-tab';
import type { ServicePerformanceAnalytics } from '@/features/tenant-admin/overview/overview.schema';

export interface PerformanceTabMountProps {
  analytics: ServicePerformanceAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
}

/**
 * Mount point for Tab 2 (`Hiệu suất dịch vụ và nhân sự`), reusing the shared
 * toolbar and URL filters owned by `TenantAnalyticsScreen`.
 */
export function PerformanceTabMount(props: PerformanceTabMountProps) {
  return <PerformanceTab {...props} />;
}

export interface FeedbackTabMountProps {
  analytics: FeedbackTrendAnalytics | undefined;
  isLoading: boolean;
  errorMessage: string | null;
}

/**
 * Mount point for Tab 3 (`Xu hướng hài lòng`), reusing the shared toolbar and
 * URL filters owned by `TenantAnalyticsScreen`.
 */
export function FeedbackTabMount(props: FeedbackTabMountProps) {
  return <FeedbackTab {...props} />;
}
