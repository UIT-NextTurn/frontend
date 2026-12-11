import 'server-only';

import { z } from 'zod';

import { isSafeHttpUrl } from '@/lib/bff/safe-url';

const serverEnvSchema = z.object({
  NEXTTURN_BACKEND_URL: z
    .string()
    .trim()
    .min(1, 'NEXTTURN_BACKEND_URL is required')
    .refine(isSafeHttpUrl, {
      message: 'NEXTTURN_BACKEND_URL must be an http or https URL',
    })
    .transform((value) => value.replace(/\/+$/, '')),
});

export interface ServerEnv {
  backendUrl: string;
}

export interface CustomerSessionSecretConfig {
  activeKeyId: string;
  activeSecret: string;
  keys: Readonly<Record<string, string>>;
}

const CUSTOMER_SECRET_KEY_ID_PATTERN = /^[a-zA-Z0-9_-]{1,16}$/;
const MIN_CUSTOMER_SECRET_LENGTH = 32;

export class ServerEnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ServerEnvError';
  }
}

/**
 * Validates and returns server-only environment configuration at request time.
 */
export function getServerEnv(): ServerEnv {
  const result = serverEnvSchema.safeParse({
    NEXTTURN_BACKEND_URL: process.env.NEXTTURN_BACKEND_URL,
  });

  if (!result.success) {
    throw new ServerEnvError('Server backend URL configuration is missing or invalid.');
  }

  return {
    backendUrl: result.data.NEXTTURN_BACKEND_URL,
  };
}

/**
 * Parses a single or comma-separated versioned CUSTOMER_SESSION_SECRET string.
 * Format: `v2:<secret>,v1:<secret>` where the first entry is the active signing key.
 * A bare secret without a colon defaults to key id `v1`.
 */
export function parseCustomerSessionSecret(raw: string | undefined): CustomerSessionSecretConfig {
  const trimmed = raw?.trim();
  if (!trimmed) {
    throw new ServerEnvError('Customer session signing secret is missing or empty.');
  }

  const entries = trimmed.split(',');
  const keys: Record<string, string> = {};
  let activeKeyId: string | null = null;
  let activeSecret: string | null = null;

  for (const rawEntry of entries) {
    const entry = rawEntry.trim();
    if (!entry) {
      throw new ServerEnvError('Customer session signing secret contains an empty key entry.');
    }

    const colonIndex = entry.indexOf(':');
    const keyId = colonIndex >= 0 ? entry.slice(0, colonIndex).trim() : 'v1';
    const secret = colonIndex >= 0 ? entry.slice(colonIndex + 1).trim() : entry;

    if (!CUSTOMER_SECRET_KEY_ID_PATTERN.test(keyId)) {
      throw new ServerEnvError('Customer session signing key identifier is invalid.');
    }

    if (secret.length < MIN_CUSTOMER_SECRET_LENGTH) {
      throw new ServerEnvError(
        `Customer session signing secret for key "${keyId}" must be at least ${MIN_CUSTOMER_SECRET_LENGTH} characters.`
      );
    }

    if (Object.prototype.hasOwnProperty.call(keys, keyId)) {
      throw new ServerEnvError(`Duplicate customer session signing key identifier "${keyId}".`);
    }

    keys[keyId] = secret;
    if (activeKeyId === null) {
      activeKeyId = keyId;
      activeSecret = secret;
    }
  }

  if (!activeKeyId || !activeSecret) {
    throw new ServerEnvError('Customer session signing secret configuration is invalid.');
  }

  return {
    activeKeyId,
    activeSecret,
    keys,
  };
}

/**
 * Reads and validates versioned CUSTOMER_SESSION_SECRET from process.env at request time.
 */
export function getCustomerSessionSecretConfig(): CustomerSessionSecretConfig {
  return parseCustomerSessionSecret(process.env.CUSTOMER_SESSION_SECRET);
}
