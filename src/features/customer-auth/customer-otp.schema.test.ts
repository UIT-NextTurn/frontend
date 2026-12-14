import {
  backendCustomerOtpSendDataSchema,
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  CUSTOMER_OTP_MAX_ATTEMPTS,
  customerLogoutRequestSchema,
  customerOtpSendRequestSchema,
  customerOtpVerifyRequestSchema,
  customerSessionInspectResponseSchema,
  customerSessionPublicSchema,
} from './customer-otp.schema';

describe('customer OTP constants', () => {
  it('exposes canonical OTP timings and fail-closed Vietnamese copy', () => {
    expect(CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS).toBe(300);
    expect(CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS).toBe(60);
    expect(CUSTOMER_OTP_MAX_ATTEMPTS).toBe(3);
    expect(CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE).toBe(
      'Không thể xác minh đăng nhập lúc này. Vui lòng thử lại sau.'
    );
  });
});

describe('customerOtpSendRequestSchema', () => {
  it('accepts valid tenantCode and email and normalizes email to trimmed lowercase', () => {
    const parsed = customerOtpSendRequestSchema.safeParse({
      tenantCode: 'pk-alpha',
      email: '  Customer.One@Example.VN ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        tenantCode: 'pk-alpha',
        email: 'customer.one@example.vn',
      });
    }
  });

  it('rejects phoneNumber and unknown keys to enforce strict Email OTP only', () => {
    const withPhone = customerOtpSendRequestSchema.safeParse({
      tenantCode: 'pk-alpha',
      email: 'customer@example.vn',
      phoneNumber: '+84912345678',
    });
    expect(withPhone.success).toBe(false);

    const phoneOnly = customerOtpSendRequestSchema.safeParse({
      tenantCode: 'pk-alpha',
      phoneNumber: '0912345678',
    });
    expect(phoneOnly.success).toBe(false);
  });

  it('rejects blank or malformed email and invalid tenantCode', () => {
    expect(
      customerOtpSendRequestSchema.safeParse({
        tenantCode: 'pk-alpha',
        email: '   ',
      }).success
    ).toBe(false);

    expect(
      customerOtpSendRequestSchema.safeParse({
        tenantCode: 'pk-alpha',
        email: 'not-an-email',
      }).success
    ).toBe(false);

    expect(
      customerOtpSendRequestSchema.safeParse({
        tenantCode: 'PK_ALPHA',
        email: 'customer@example.vn',
      }).success
    ).toBe(false);
  });
});

describe('customerOtpVerifyRequestSchema', () => {
  it('accepts valid 6-digit OTP and normalizes email', () => {
    const parsed = customerOtpVerifyRequestSchema.safeParse({
      tenantCode: 'pk-alpha',
      email: ' Guest@Example.VN ',
      otp: ' 123456 ',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
      });
    }
  });

  it('rejects non-6-digit OTPs and phoneNumber fields', () => {
    expect(
      customerOtpVerifyRequestSchema.safeParse({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '12345',
      }).success
    ).toBe(false);

    expect(
      customerOtpVerifyRequestSchema.safeParse({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '12ab56',
      }).success
    ).toBe(false);

    expect(
      customerOtpVerifyRequestSchema.safeParse({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
        phoneNumber: '0912345678',
      }).success
    ).toBe(false);
  });
});

describe('customerLogoutRequestSchema', () => {
  it('accepts empty payload, tenant-scoped logout, and clearAll logout', () => {
    expect(customerLogoutRequestSchema.safeParse({}).success).toBe(true);
    expect(customerLogoutRequestSchema.safeParse({ tenantCode: 'pk-alpha' }).success).toBe(true);
    expect(customerLogoutRequestSchema.safeParse({ clearAll: true }).success).toBe(true);
    expect(customerLogoutRequestSchema.safeParse({ extra: 'nope' }).success).toBe(false);
  });
});

describe('backend and public session schemas', () => {
  it('parses backend OTP send metadata', () => {
    const parsed = backendCustomerOtpSendDataSchema.safeParse({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
      existingUser: true,
    });

    expect(parsed.success).toBe(true);
  });

  it('validates authenticated, expired, and unauthenticated inspect states', () => {
    const publicSession = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'deadbeef1234567890',
      verifiedEmail: 'guest@example.vn',
      claimedPhone: '0912345678',
      source: 'otp' as const,
      issuedAt: '2026-12-11T10:00:00.000Z',
      expiresAt: '2027-01-15T10:00:00.000Z',
    };

    expect(customerSessionPublicSchema.safeParse(publicSession).success).toBe(true);
    expect(
      customerSessionInspectResponseSchema.safeParse({
        status: 'authenticated',
        tenantCode: 'pk-alpha',
        session: publicSession,
      }).success
    ).toBe(true);
    expect(
      customerSessionInspectResponseSchema.safeParse({
        status: 'expired',
        tenantCode: 'pk-alpha',
        session: null,
      }).success
    ).toBe(true);
    expect(
      customerSessionInspectResponseSchema.safeParse({
        status: 'unauthenticated',
        tenantCode: 'pk-alpha',
        session: null,
      }).success
    ).toBe(true);
  });

  it('validates widget Customer session projections including phone-only assertions and rejects empty contacts', () => {
    const phoneOnlyWidgetSession = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'deadbeef1234567890',
      verifiedEmail: '',
      claimedPhone: '0901234567',
      assertedFullName: 'Nguyễn Văn Khách',
      source: 'widget' as const,
      issuedAt: '2026-12-13T10:00:00.000Z',
      expiresAt: '2026-12-13T10:30:00.000Z',
    };

    expect(customerSessionPublicSchema.safeParse(phoneOnlyWidgetSession).success).toBe(true);
    expect(
      customerSessionPublicSchema.safeParse({
        ...phoneOnlyWidgetSession,
        verifiedEmail: 'khach@example.com',
        claimedPhone: undefined,
      }).success
    ).toBe(true);
    expect(
      customerSessionPublicSchema.safeParse({
        ...phoneOnlyWidgetSession,
        claimedPhone: undefined,
      }).success
    ).toBe(false);
    expect(
      customerSessionPublicSchema.safeParse({
        ...phoneOnlyWidgetSession,
        source: 'otp' as const,
      }).success
    ).toBe(false);
  });
});
