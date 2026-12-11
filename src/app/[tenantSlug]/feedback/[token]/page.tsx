import type { Metadata } from 'next';

import { FeedbackExperience } from '@/features/feedback/feedback-experience';

export const metadata: Metadata = {
  title: 'Đánh giá trải nghiệm — NextTurn',
  referrer: 'no-referrer',
};

export interface FeedbackRouteProps {
  params: Promise<{ tenantSlug: string; token: string }>;
}

/**
 * Customer Feedback route. The one-time token lives in the URL path, so the
 * page opts out of the Referer header entirely.
 */
export default async function FeedbackPage({ params }: FeedbackRouteProps) {
  const { tenantSlug, token } = await params;
  return <FeedbackExperience tenantSlug={tenantSlug} token={token} />;
}
