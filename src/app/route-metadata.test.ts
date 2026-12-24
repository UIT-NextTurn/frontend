/** @jest-environment node */

import { metadata as adminOverviewMetadata } from '@/app/admin/(console)/page';
import { metadata as adminQuotasMetadata } from '@/app/admin/(console)/quotas/page';
import { metadata as adminTenantsMetadata } from '@/app/admin/(console)/tenants/page';
import { metadata as bookingMetadata } from '@/app/[tenantSlug]/book/page';
import { metadata as checkInMetadata } from '@/app/[tenantSlug]/check-in/page';
import { metadata as displayMetadata } from '@/app/[tenantSlug]/display/page';
import { metadata as discoveryMetadata } from '@/app/[tenantSlug]/page';
import { generateMetadata as generateTicketMetadata } from '@/app/[tenantSlug]/tickets/[code]/page';
import { metadata as ticketRecoverMetadata } from '@/app/[tenantSlug]/tickets/recover/page';
import { metadata as widgetMetadata } from '@/app/[tenantSlug]/widget/page';

describe('Route metadata titles (WCAG 2.2 SC 2.4.2)', () => {
  it('exports unique, descriptive titles across all admin console, customer, and booking routes', async () => {
    const ticketMetadata = await generateTicketMetadata({
      params: Promise.resolve({ tenantSlug: 'pk-alpha', code: 'A-001' }),
    });

    const titles = [
      adminOverviewMetadata.title,
      adminTenantsMetadata.title,
      adminQuotasMetadata.title,
      checkInMetadata.title,
      displayMetadata.title,
      ticketMetadata.title,
      ticketRecoverMetadata.title,
      discoveryMetadata.title,
      bookingMetadata.title,
      widgetMetadata.title,
    ];

    for (const title of titles) {
      expect(typeof title).toBe('string');
      expect((title as string).trim().length).toBeGreaterThan(0);
      expect(title).toContain('NextTurn');
    }

    expect(new Set(titles).size).toBe(titles.length);
    expect(ticketMetadata.title).toContain('A-001');
  });
});
