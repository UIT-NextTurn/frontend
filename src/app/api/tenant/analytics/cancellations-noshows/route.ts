import { createAnalyticsRoute } from '@/features/tenant-admin/analytics/analytics-route';
import { cancellationNoShowAnalyticsSchema } from '@/features/tenant-admin/analytics/analytics.schema';

export const GET = createAnalyticsRoute({
  path: '/api/v1/dashboard/analytics/cancellations-noshows',
  schema: cancellationNoShowAnalyticsSchema,
  invalidDataMessage: 'Dữ liệu hủy lịch và vắng mặt trả về không hợp lệ. Vui lòng thử lại.',
});
