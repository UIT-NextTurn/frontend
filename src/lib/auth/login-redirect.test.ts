import {
  buildLoginRedirectUrl,
  describeReturnDestination,
  extractTenantCodeFromPath,
  isAdminRoutePath,
  resolvePostLoginDestination,
  sanitizeNextPath,
} from './login-redirect';

describe('login-redirect helpers', () => {
  describe('sanitizeNextPath', () => {
    it.each([
      { input: '/pk-alpha/counter/intake', expected: '/pk-alpha/counter/intake' },
      {
        input: '/pk-alpha/tenant/schedule?tab=weekly',
        expected: '/pk-alpha/tenant/schedule?tab=weekly',
      },
      { input: '/admin/quotas', expected: '/admin/quotas' },
      { input: '  /admin/tenants?status=PENDING  ', expected: '/admin/tenants?status=PENDING' },
    ])('preserves safe relative path $input', ({ input, expected }) => {
      expect(sanitizeNextPath(input)).toBe(expected);
    });

    it.each([
      null,
      undefined,
      '',
      '   ',
      'https://evil.example/pk-alpha/counter',
      'http://evil.example/admin',
      '//evil.example/pk-alpha/counter',
      '/\\evil.example/admin',
      '/pk-alpha\\counter',
      'pk-alpha/counter',
      '/api/auth/token',
      '/api/tenant/services',
      '/login',
      '/login?reason=expired',
      '/admin/login',
      '/admin/login?error=outage',
      '/auth/callback?code=abc',
      '/pk-alpha/counter\nSet-Cookie: bad=1',
    ])('rejects unsafe or loop path %p', (input) => {
      expect(sanitizeNextPath(input)).toBeNull();
    });
  });

  describe('isAdminRoutePath', () => {
    it('identifies /admin and /admin/* routes while excluding /admin/login and tenant routes', () => {
      expect(isAdminRoutePath('/admin')).toBe(true);
      expect(isAdminRoutePath('/admin/quotas?page=2')).toBe(true);
      expect(isAdminRoutePath('/admin/login')).toBe(false);
      expect(isAdminRoutePath('/pk-alpha/tenant')).toBe(false);
      expect(isAdminRoutePath('//evil.example/admin')).toBe(false);
    });
  });

  describe('extractTenantCodeFromPath', () => {
    it('extracts valid tenantCode from tenant and counter routes', () => {
      expect(extractTenantCodeFromPath('/pk-alpha/counter/intake')).toBe('pk-alpha');
      expect(extractTenantCodeFromPath('/pk-alpha/tenant/services?page=1')).toBe('pk-alpha');
      expect(extractTenantCodeFromPath('/admin/quotas')).toBeNull();
      expect(extractTenantCodeFromPath('/INVALID_CODE/counter')).toBeNull();
      expect(extractTenantCodeFromPath('/%E0%A4%A/counter')).toBeNull();
      expect(extractTenantCodeFromPath(null)).toBeNull();
    });
  });

  describe('buildLoginRedirectUrl', () => {
    it('builds tenant login URL with reason=expired, tenantCode, and encoded next', () => {
      expect(
        buildLoginRedirectUrl({
          reason: 'expired',
          nextPath: '/pk-alpha/counter/intake?point=2',
        })
      ).toBe(
        '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake%3Fpoint%3D2'
      );
    });

    it('builds admin login URL without tenantCode for /admin/* paths', () => {
      expect(
        buildLoginRedirectUrl({
          reason: 'expired',
          nextPath: '/admin/quotas',
        })
      ).toBe('/admin/login?reason=expired&next=%2Fadmin%2Fquotas');
    });

    it('builds tenant and admin login URLs with reason=unavailable while preserving tenantCode and next', () => {
      expect(
        buildLoginRedirectUrl({
          reason: 'unavailable',
          nextPath: '/pk-alpha/counter/intake?point=2',
        })
      ).toBe(
        '/login?reason=unavailable&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake%3Fpoint%3D2'
      );

      expect(
        buildLoginRedirectUrl({
          reason: 'unavailable',
          nextPath: '/admin/quotas',
        })
      ).toBe('/admin/login?reason=unavailable&next=%2Fadmin%2Fquotas');
    });

    it('drops unsafe next paths and uses explicit portal/tenantCode when provided', () => {
      expect(
        buildLoginRedirectUrl({
          portal: 'tenant',
          reason: 'expired',
          tenantCode: 'pk-beta',
          nextPath: 'https://evil.example/steal',
        })
      ).toBe('/login?reason=expired&tenantCode=pk-beta');

      expect(
        buildLoginRedirectUrl({
          portal: 'admin',
          reason: 'expired',
          nextPath: '/pk-alpha/tenant',
        })
      ).toBe('/admin/login?reason=expired');
    });
  });

  describe('resolvePostLoginDestination', () => {
    it('honors matching role and tenant deep routes', () => {
      expect(resolvePostLoginDestination('SUPERADMIN', null, '/admin/quotas?tab=alerts')).toBe(
        '/admin/quotas?tab=alerts'
      );
      expect(
        resolvePostLoginDestination('TENANT_ADMIN', 'pk-alpha', '/pk-alpha/tenant/schedule')
      ).toBe('/pk-alpha/tenant/schedule');
      expect(
        resolvePostLoginDestination('TENANT_ADMIN', 'pk-alpha', '/pk-alpha/counter/intake')
      ).toBe('/pk-alpha/counter/intake');
      expect(
        resolvePostLoginDestination('COUNTER_STAFF', 'pk-alpha', '/pk-alpha/counter/intake')
      ).toBe('/pk-alpha/counter/intake');
    });

    it('falls back to default portal root on role or tenant mismatch', () => {
      expect(resolvePostLoginDestination('SUPERADMIN', null, '/pk-alpha/tenant')).toBe('/admin');
      expect(
        resolvePostLoginDestination('TENANT_ADMIN', 'pk-alpha', '/pk-beta/tenant/services')
      ).toBe('/pk-alpha/tenant');
      expect(resolvePostLoginDestination('TENANT_ADMIN', 'pk-alpha', '/admin/quotas')).toBe(
        '/pk-alpha/tenant'
      );
      expect(
        resolvePostLoginDestination('COUNTER_STAFF', 'pk-alpha', '/pk-alpha/tenant/services')
      ).toBe('/pk-alpha/counter');
      expect(
        resolvePostLoginDestination('COUNTER_STAFF', 'pk-alpha', '/pk-beta/counter/intake')
      ).toBe('/pk-alpha/counter');
    });

    it('returns null for unrecognized role', () => {
      expect(
        resolvePostLoginDestination('UNKNOWN_ROLE', 'pk-alpha', '/pk-alpha/counter')
      ).toBeNull();
    });
  });

  describe('describeReturnDestination', () => {
    it.each([
      { path: '/admin', expected: 'Tổng quan nền tảng' },
      { path: '/admin/tenants', expected: 'Quản lý cơ sở' },
      { path: '/admin/quotas', expected: 'Theo dõi hạn ngạch' },
      { path: '/pk-alpha/counter', expected: 'Bảng điều phối hàng đợi' },
      { path: '/pk-alpha/counter/intake', expected: 'Tiếp nhận tại quầy' },
      { path: '/pk-alpha/counter/qr', expected: 'Màn hình QR Điểm tiếp đón' },
      { path: '/pk-alpha/counter/qr/stand', expected: 'Màn hình hiển thị QR' },
      { path: '/pk-alpha/tenant', expected: 'Tổng quan cơ sở' },
      { path: '/pk-alpha/tenant/schedule', expected: 'Lịch làm việc' },
      { path: '/pk-alpha/tenant/services', expected: 'Danh mục dịch vụ' },
      { path: '/pk-alpha/tenant/staff', expected: 'Nhân sự cơ sở' },
      { path: '/pk-alpha/tenant/reception-points', expected: 'Điểm tiếp đón' },
      { path: '/pk-alpha/tenant/analytics', expected: 'Báo cáo & thống kê' },
      { path: '/pk-alpha/tenant/feedback', expected: 'Đánh giá khách hàng' },
      { path: '/pk-alpha/tenant/notifications', expected: 'Thông báo' },
      { path: '/pk-alpha/tenant/widget', expected: 'Tiện ích đặt lịch' },
      { path: '/pk-alpha/tenant/sso', expected: 'Cấu hình đăng nhập (SSO)' },
      { path: '/pk-alpha/tenant/unknown', expected: 'Cổng quản trị cơ sở' },
      { path: '/login', expected: null },
    ])('describes $path as $expected', ({ path, expected }) => {
      expect(describeReturnDestination(path)).toBe(expected);
    });
  });
});
