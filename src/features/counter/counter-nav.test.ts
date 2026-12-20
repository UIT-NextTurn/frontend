import { buildCounterNavItems, isCounterNavActive } from './counter-nav';

describe('counter navigation', () => {
  it('builds the three operational rail links from the tenant slug', () => {
    expect(buildCounterNavItems('pk-alpha')).toEqual([
      {
        id: 'console',
        label: 'Bảng điều phối',
        href: '/pk-alpha/counter',
        icon: 'console',
        exact: true,
      },
      {
        id: 'intake',
        label: 'Tiếp nhận tại quầy',
        href: '/pk-alpha/counter/intake',
        icon: 'intake',
      },
      {
        id: 'qr',
        label: 'Màn hình QR',
        href: '/pk-alpha/counter/qr',
        icon: 'qr',
      },
    ]);
  });

  it('marks only the matching route active and handles trailing slashes', () => {
    const items = buildCounterNavItems('pk-alpha');
    const consoleItem = items[0];
    const intakeItem = items[1];
    const qrItem = items[2];

    expect(consoleItem).toBeDefined();
    expect(intakeItem).toBeDefined();
    expect(qrItem).toBeDefined();

    if (!consoleItem || !intakeItem || !qrItem) {
      return;
    }

    expect(isCounterNavActive('/pk-alpha/counter/', consoleItem)).toBe(true);
    expect(isCounterNavActive('/pk-alpha/counter/intake', consoleItem)).toBe(false);
    expect(isCounterNavActive('/pk-alpha/counter/intake', intakeItem)).toBe(true);
    expect(isCounterNavActive('/pk-alpha/counter/intake/scan', intakeItem)).toBe(true);
    expect(isCounterNavActive('/pk-alpha/counter/qr', qrItem)).toBe(true);
    expect(isCounterNavActive('/pk-alpha/counter/qrx', qrItem)).toBe(false);
  });
});
