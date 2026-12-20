import { createAnalyticsRoute } from '@/features/tenant-admin/analytics/analytics-route';
import { feedbackTrendAnalyticsSchema } from '@/features/tenant-admin/analytics/analytics.schema';

export const GET = createAnalyticsRoute({
  path: '/api/v1/dashboard/analytics/feedback-trends',
  schema: feedbackTrendAnalyticsSchema,
  invalidDataMessage: 'Dữ liệu xu hướng hài lòng trả về không hợp lệ. Vui lòng thử lại.',
});
