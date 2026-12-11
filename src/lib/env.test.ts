/** @jest-environment node */

import {
  getCustomerSessionSecretConfig,
  getServerEnv,
  parseCustomerSessionSecret,
  ServerEnvError,
} from './env';

describe('getServerEnv', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns the normalized backendUrl without trailing slashes', () => {
    process.env.NEXTTURN_BACKEND_URL = 'https://api.nextturn.vn///';
    expect(getServerEnv()).toEqual({ backendUrl: 'https://api.nextturn.vn' });
  });

  it('throws ServerEnvError when NEXTTURN_BACKEND_URL is missing or unsafe', () => {
    delete process.env.NEXTTURN_BACKEND_URL;
    expect(() => getServerEnv()).toThrow(ServerEnvError);

    process.env.NEXTTURN_BACKEND_URL = 'ftp://invalid.example.vn';
    expect(() => getServerEnv()).toThrow(ServerEnvError);
  });
});

describe('parseCustomerSessionSecret', () => {
  const secretV1 = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4';
  const secretV2 = 'z9y8x7w6v5u4z9y8x7w6v5u4z9y8x7w6';

  it('parses versioned comma-separated rotation entries with first key active', () => {
    const config = parseCustomerSessionSecret(`v2:${secretV2},v1:${secretV1}`);

    expect(config).toEqual({
      activeKeyId: 'v2',
      activeSecret: secretV2,
      keys: {
        v2: secretV2,
        v1: secretV1,
      },
    });
  });

  it('defaults a bare secret without colon to key id v1', () => {
    const config = parseCustomerSessionSecret(secretV1);

    expect(config).toEqual({
      activeKeyId: 'v1',
      activeSecret: secretV1,
      keys: {
        v1: secretV1,
      },
    });
  });

  it('preserves colons inside the secret value after the first key separator', () => {
    const secretWithColon = 'part1:part2:part3:part4:123456789012';
    const config = parseCustomerSessionSecret(`v3:${secretWithColon}`);

    expect(config).toEqual({
      activeKeyId: 'v3',
      activeSecret: secretWithColon,
      keys: {
        v3: secretWithColon,
      },
    });
  });

  it.each([
    { label: 'missing', value: undefined },
    { label: 'empty', value: '   ' },
    { label: 'bare secret too short', value: 'short-secret' },
    { label: 'versioned secret too short', value: 'v1:too-short' },
    { label: 'invalid key id', value: `bad key:${secretV1}` },
    { label: 'empty key id', value: `:${secretV1}` },
    { label: 'empty trailing entry', value: `v1:${secretV1},` },
    { label: 'duplicate key ids', value: `v1:${secretV2},v1:${secretV1}` },
  ])('throws ServerEnvError when CUSTOMER_SESSION_SECRET is $label', ({ value }) => {
    expect(() => parseCustomerSessionSecret(value)).toThrow(ServerEnvError);
  });
});

describe('getCustomerSessionSecretConfig', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('reads and parses CUSTOMER_SESSION_SECRET from process.env', () => {
    const secret = 'k12345678901234567890123456789012';
    process.env.CUSTOMER_SESSION_SECRET = `v2:${secret}`;

    expect(getCustomerSessionSecretConfig()).toEqual({
      activeKeyId: 'v2',
      activeSecret: secret,
      keys: { v2: secret },
    });
  });

  it('throws ServerEnvError when CUSTOMER_SESSION_SECRET is unset', () => {
    delete process.env.CUSTOMER_SESSION_SECRET;
    expect(() => getCustomerSessionSecretConfig()).toThrow(ServerEnvError);
  });
});
