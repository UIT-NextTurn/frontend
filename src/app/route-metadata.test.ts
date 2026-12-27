/** @jest-environment node */

import { metadata as adminConsoleLayoutMetadata } from '@/app/admin/(console)/layout';
import { metadata as adminOverviewMetadata } from '@/app/admin/(console)/page';
import { metadata as adminQuotasMetadata } from '@/app/admin/(console)/quotas/page';
import { metadata as adminTenantsMetadata } from '@/app/admin/(console)/tenants/page';
import { metadata as rootLayoutMetadata } from '@/app/layout';
import { metadata as bookingMetadata } from '@/app/[tenantSlug]/(customer)/book/page';
import { metadata as checkInMetadata } from '@/app/[tenantSlug]/(customer)/check-in/page';
import { metadata as discoveryMetadata } from '@/app/[tenantSlug]/(customer)/page';
import { generateMetadata as generateTicketMetadata } from '@/app/[tenantSlug]/(customer)/tickets/[code]/page';
import { metadata as ticketRecoverMetadata } from '@/app/[tenantSlug]/(customer)/tickets/recover/page';
import { metadata as displayMetadata } from '@/app/[tenantSlug]/display/page';
import { metadata as widgetMetadata } from '@/app/[tenantSlug]/widget/page';

describe('Route metadata titles (WCAG 2.2 SC 2.4.2)', () => {
  it('configures the root layout title template for consistent brand suffixes', () => {
    expect(rootLayoutMetadata.title).toEqual({
      default: 'NextTurn — Quản lý hàng đợi & Đặt lịch hẹn',
      template: '%s — NextTurn',
    });
    expect(adminConsoleLayoutMetadata.title).toEqual({
      default: 'Quản trị viên nền tảng',
      template: '%s — NextTurn',
    });
  });

  it('exports unique, descriptive, suffix-free titles across all admin console, customer, and booking routes', async () => {
    const ticketMetadata = await generateTicketMetadata({
      params: Promise.resolve({ tenantSlug: 'pk-alpha', code: 'A-001' }),
    });
    const fallbackTicketMetadata = await generateTicketMetadata({
      params: Promise.resolve({ tenantSlug: 'pk-alpha', code: '   ' }),
    });

    const titles = [
      adminOverviewMetadata.title,
      adminTenantsMetadata.title,
      adminQuotasMetadata.title,
      checkInMetadata.title,
      displayMetadata.title,
      ticketMetadata.title,
      fallbackTicketMetadata.title,
      ticketRecoverMetadata.title,
      discoveryMetadata.title,
      bookingMetadata.title,
      widgetMetadata.title,
    ];

    for (const title of titles) {
      expect(typeof title).toBe('string');
      expect((title as string).trim().length).toBeGreaterThan(0);
      expect(title).not.toContain('NextTurn');
    }

    expect(new Set(titles).size).toBe(titles.length);
    expect(ticketMetadata.title).toBe('Phiếu thứ tự A-001');
    expect(fallbackTicketMetadata.title).toBe('Theo dõi phiếu thứ tự');
  });
});
