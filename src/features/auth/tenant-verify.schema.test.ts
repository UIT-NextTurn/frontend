import { tenantVerifyResponseDataSchema, tenantVerifySchema } from './tenant-verify.schema';

describe('tenantVerifySchema', () => {
  it('trims outer whitespace and accepts valid 3-30 char lowercase alphanumeric/hyphen tenant codes', () => {
    expect(tenantVerifySchema.parse({ tenantCode: '  pk-alpha-01  ' })).toEqual({
      tenantCode: 'pk-alpha-01',
    });
    expect(tenantVerifySchema.parse({ tenantCode: 'abc' })).toEqual({
      tenantCode: 'abc',
    });
    expect(tenantVerifySchema.parse({ tenantCode: 'a'.repeat(30) })).toEqual({
      tenantCode: 'a'.repeat(30),
    });
  });

  it('rejects empty, out-of-range, uppercase, spaces, underscores, and Vietnamese accents', () => {
    const invalidInputs = [
      '',
      '   ',
      'ab',
      'a'.repeat(31),
      'PK-ALPHA',
      'pk_alpha',
      'pk alpha',
      'pk-ánh',
    ];

    for (const input of invalidInputs) {
      const result = tenantVerifySchema.safeParse({ tenantCode: input });
      expect(result.success).toBe(false);
    }
  });
});

describe('tenantVerifyResponseDataSchema logoUrl', () => {
  const baseResponse = {
    tenantId: 't-1',
    tenantCode: 'pk-alpha',
    tenantName: 'Phòng khám Alpha',
    status: 'ACTIVE' as const,
    organisationId: 'org-1',
    loginUrl: 'https://sso.example.com/realms/nextturn/auth',
    allowedRoles: ['TENANT_ADMIN'],
  };

  it('accepts a missing logoUrl without failing the payload', () => {
    const parsed = tenantVerifyResponseDataSchema.parse(baseResponse);
    expect(parsed.logoUrl).toBeUndefined();
  });

  it('preserves valid http and https logo URLs', () => {
    expect(
      tenantVerifyResponseDataSchema.parse({
        ...baseResponse,
        logoUrl: 'https://cdn.example.com/logo.png',
      }).logoUrl
    ).toBe('https://cdn.example.com/logo.png');
    expect(
      tenantVerifyResponseDataSchema.parse({
        ...baseResponse,
        logoUrl: 'http://localhost:3000/logo.png',
      }).logoUrl
    ).toBe('http://localhost:3000/logo.png');
  });

  it('normalizes malformed or unsafe logo URLs to null without failing the payload', () => {
    for (const logoUrl of [
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'not-a-url',
      '',
      null,
    ]) {
      const parsed = tenantVerifyResponseDataSchema.parse({ ...baseResponse, logoUrl });
      expect(parsed.logoUrl).toBeNull();
    }
  });
});
