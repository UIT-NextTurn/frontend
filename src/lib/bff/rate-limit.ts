import 'server-only';

import { LRUCache } from 'lru-cache';
import { NextResponse } from 'next/server';

import { buildBffErrorResponse } from '@/lib/bff/envelope';

export type RateLimitDimension = 'ip' | 'phone' | 'code' | 'email';

export interface RateLimitRule {
  scope?: string;
  dimension: RateLimitDimension;
  identifier: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitWindowCheck {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export interface RateLimitConsumeResult {
  allowed: boolean;
  retryAfterSeconds: number;
  blockedDimension?: RateLimitDimension;
  remaining: number;
}

interface BucketEntry {
  timestamps: number[];
}

export interface InMemoryRateLimitStoreOptions {
  maxKeys?: number;
}

const DEFAULT_MAX_KEYS = 10_000;
const DEFAULT_STORE_SYMBOL = Symbol.for('nextturn.customer.rateLimitStore');

interface GlobalWithRateLimitStore {
  [DEFAULT_STORE_SYMBOL]?: InMemoryRateLimitStore;
}

/**
 * Bounded sliding-window rate-limit store backed by in-process LRU memory.
 * Targets single-replica deployments; horizontal scaling will introduce an
 * async Valkey adapter.
 */
export class InMemoryRateLimitStore {
  private readonly buckets: LRUCache<string, BucketEntry>;

  constructor(options: InMemoryRateLimitStoreOptions = {}) {
    const maxKeys = Math.max(1, Math.floor(options.maxKeys ?? DEFAULT_MAX_KEYS));
    this.buckets = new LRUCache<string, BucketEntry>({ max: maxKeys });
  }

  get size(): number {
    return this.buckets.size;
  }

  check(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): RateLimitWindowCheck {
    const active = this.readActiveTimestamps(key, windowMs, nowMs);
    if (active.length >= limit) {
      const oldestBlocking = active[active.length - limit] ?? active[0] ?? nowMs;
      const retryAfterMs = Math.max(1, oldestBlocking + windowMs - nowMs);
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
        remaining: 0,
      };
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, limit - active.length),
    };
  }

  record(key: string, windowMs: number, nowMs: number = Date.now()): void {
    const active = this.readActiveTimestamps(key, windowMs, nowMs);
    active.push(nowMs);

    this.buckets.set(
      key,
      {
        timestamps: active,
      },
      { ttl: Math.max(1, windowMs) }
    );
  }

  consume(
    key: string,
    limit: number,
    windowMs: number,
    nowMs: number = Date.now()
  ): RateLimitWindowCheck {
    const checked = this.check(key, limit, windowMs, nowMs);
    if (!checked.allowed) {
      return checked;
    }

    this.record(key, windowMs, nowMs);
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, checked.remaining - 1),
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private readActiveTimestamps(key: string, windowMs: number, nowMs: number): number[] {
    const entry = this.buckets.peek(key);
    if (!entry) {
      return [];
    }

    const cutoff = nowMs - windowMs;
    const active = entry.timestamps.filter((timestamp) => timestamp > cutoff);
    if (active.length === 0) {
      this.buckets.delete(key);
      return [];
    }

    if (active.length !== entry.timestamps.length) {
      entry.timestamps = active;
    }

    return [...active];
  }
}

function readGlobalStoreContainer(): GlobalWithRateLimitStore {
  return globalThis as typeof globalThis & GlobalWithRateLimitStore;
}

/**
 * Returns the process-wide default bounded InMemoryRateLimitStore singleton.
 */
export function getDefaultRateLimitStore(): InMemoryRateLimitStore {
  const globalTarget = readGlobalStoreContainer();
  if (!globalTarget[DEFAULT_STORE_SYMBOL]) {
    globalTarget[DEFAULT_STORE_SYMBOL] = new InMemoryRateLimitStore();
  }
  return globalTarget[DEFAULT_STORE_SYMBOL];
}

/**
 * Clears all tracked entries in the process-wide default rate-limit store.
 */
export function resetDefaultRateLimitStore(): void {
  const globalTarget = readGlobalStoreContainer();
  globalTarget[DEFAULT_STORE_SYMBOL]?.reset();
}

/**
 * Extracts client IP from reverse-proxy forwarding headers with an 'unknown' fallback.
 */
export function extractClientIp(request: Request): string {
  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0]?.trim();
    if (firstIp) {
      return firstIp;
    }
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }

  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) {
    return cfIp;
  }

  return 'unknown';
}

/**
 * Normalizes a rate-limit identifier by dimension before bucketing.
 */
export function normalizeRateLimitIdentifier(dimension: RateLimitDimension, raw: string): string {
  const trimmed = raw.trim();
  switch (dimension) {
    case 'ip':
    case 'email':
      return trimmed.toLowerCase();
    case 'phone':
      return trimmed.replace(/[\s().-]+/g, '');
    case 'code':
      return trimmed.toUpperCase();
  }
}

function buildBucketKey(rule: RateLimitRule): string | null {
  const normalized = normalizeRateLimitIdentifier(rule.dimension, rule.identifier);
  if (!normalized) {
    return null;
  }

  const scope = rule.scope?.trim() || 'default';
  return `${scope}:${rule.dimension}:${normalized}`;
}

export interface CheckRateLimitsOptions {
  store?: InMemoryRateLimitStore;
  nowMs?: number;
}

/**
 * Evaluates all rate-limit rules atomically before recording usage: when any
 * dimension is exhausted, none of the other dimensions are incremented.
 */
export function checkRateLimits(
  rules: readonly RateLimitRule[],
  options: CheckRateLimitsOptions = {}
): RateLimitConsumeResult {
  const store = options.store ?? getDefaultRateLimitStore();
  const nowMs = options.nowMs ?? Date.now();

  const resolvedRules: Array<{ rule: RateLimitRule; key: string }> = [];
  for (const rule of rules) {
    if (rule.limit <= 0 || rule.windowMs <= 0) {
      continue;
    }
    const key = buildBucketKey(rule);
    if (key) {
      resolvedRules.push({ rule, key });
    }
  }

  let blockedResult: RateLimitConsumeResult | null = null;
  let minRemaining = Number.POSITIVE_INFINITY;

  for (const { rule, key } of resolvedRules) {
    const check = store.check(key, rule.limit, rule.windowMs, nowMs);
    if (!check.allowed) {
      if (!blockedResult || check.retryAfterSeconds > blockedResult.retryAfterSeconds) {
        blockedResult = {
          allowed: false,
          retryAfterSeconds: check.retryAfterSeconds,
          blockedDimension: rule.dimension,
          remaining: 0,
        };
      }
    } else {
      minRemaining = Math.min(minRemaining, Math.max(0, check.remaining - 1));
    }
  }

  if (blockedResult) {
    return blockedResult;
  }

  for (const { rule, key } of resolvedRules) {
    store.record(key, rule.windowMs, nowMs);
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Number.isFinite(minRemaining) ? minRemaining : 0,
  };
}

/**
 * Builds a standardized 429 JSON error response with Retry-After header and
 * dynamic remaining wait seconds in plain Vietnamese copy.
 */
export function buildRateLimitResponse(retryAfterSeconds: number): NextResponse {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  const response = buildBffErrorResponse(
    429,
    'SYS_001',
    `Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau ${seconds} giây.`,
    { retryAfterSeconds: seconds }
  );
  response.headers.set('Retry-After', String(seconds));
  return response;
}

/**
 * Enforces Customer BFF rate-limit rules and returns a 429 response with dynamic
 * Retry-After when exceeded, or null when the request is allowed.
 */
export function enforceCustomerRateLimits(
  rules: readonly RateLimitRule[],
  options: CheckRateLimitsOptions = {}
): NextResponse | null {
  const result = checkRateLimits(rules, options);
  if (result.allowed) {
    return null;
  }

  return buildRateLimitResponse(result.retryAfterSeconds);
}

const ONE_MINUTE_MS = 60_000;
const FIVE_MINUTES_MS = 300_000;

export interface OtpSendRateLimitExtras {
  phone?: string;
  code?: string;
}

/**
 * Shared rate-limit rule builders for Customer-facing BFF Route Handlers across
 * Wave 1-4 (OTP auth, appointment lookup/cancel/reschedule, and ticket recovery).
 */
export const CUSTOMER_RATE_LIMIT_POLICIES = {
  otpSend(request: Request, email: string, extras: OtpSendRateLimitExtras = {}): RateLimitRule[] {
    const scope = 'customer:otp:send';
    const rules: RateLimitRule[] = [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 20,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'email', identifier: email, limit: 5, windowMs: FIVE_MINUTES_MS },
    ];
    if (extras.phone?.trim()) {
      rules.push({
        scope,
        dimension: 'phone',
        identifier: extras.phone,
        limit: 5,
        windowMs: FIVE_MINUTES_MS,
      });
    }
    if (extras.code?.trim()) {
      rules.push({
        scope,
        dimension: 'code',
        identifier: extras.code,
        limit: 10,
        windowMs: FIVE_MINUTES_MS,
      });
    }
    return rules;
  },

  otpVerify(request: Request, email: string, code: string): RateLimitRule[] {
    const scope = 'customer:otp:verify';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 20,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'email', identifier: email, limit: 10, windowMs: FIVE_MINUTES_MS },
      { scope, dimension: 'code', identifier: code, limit: 10, windowMs: FIVE_MINUTES_MS },
    ];
  },

  bookingContactOtpSend(request: Request, email: string): RateLimitRule[] {
    const scope = 'customer:booking-contact:otp:send';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 20,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'email', identifier: email, limit: 5, windowMs: FIVE_MINUTES_MS },
    ];
  },

  bookingContactOtpVerify(request: Request, email: string, code: string): RateLimitRule[] {
    const scope = 'customer:booking-contact:otp:verify';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 30,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'email', identifier: email, limit: 10, windowMs: FIVE_MINUTES_MS },
      { scope, dimension: 'code', identifier: code, limit: 5, windowMs: FIVE_MINUTES_MS },
    ];
  },

  logout(request: Request): RateLimitRule[] {
    return [
      {
        scope: 'customer:logout',
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 30,
        windowMs: ONE_MINUTE_MS,
      },
    ];
  },

  appointmentLookup(request: Request, phone: string, code: string): RateLimitRule[] {
    const scope = 'customer:appointments:lookup';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 30,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'phone', identifier: phone, limit: 15, windowMs: FIVE_MINUTES_MS },
      { scope, dimension: 'code', identifier: code, limit: 15, windowMs: FIVE_MINUTES_MS },
    ];
  },

  appointmentMutation(request: Request, phone: string, code: string): RateLimitRule[] {
    const scope = 'customer:appointments:mutation';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 20,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'phone', identifier: phone, limit: 10, windowMs: FIVE_MINUTES_MS },
      { scope, dimension: 'code', identifier: code, limit: 10, windowMs: FIVE_MINUTES_MS },
    ];
  },

  ticketRecover(request: Request, phone: string): RateLimitRule[] {
    const scope = 'customer:tickets:recover';
    return [
      {
        scope,
        dimension: 'ip',
        identifier: extractClientIp(request),
        limit: 20,
        windowMs: ONE_MINUTE_MS,
      },
      { scope, dimension: 'phone', identifier: phone, limit: 10, windowMs: FIVE_MINUTES_MS },
    ];
  },
} as const;
