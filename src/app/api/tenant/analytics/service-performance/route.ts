import { createAnalyticsRoute } from '@/features/tenant-admin/analytics/analytics-route';
import { servicePerformanceAnalyticsSchema } from '@/features/tenant-admin/overview/overview.schema';

export const GET = createAnalyticsRoute({
  path: '/api/v1/dashboard/analytics/service-performance',
  schema: servicePerformanceAnalyticsSchema,
  invalidDataMessage: 'Dữ liệu hiệu suất dịch vụ trả về không hợp lệ. Vui lòng thử lại.',
});
