import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

import { normalizeWidgetOrigin } from '@/lib/widget/widget-origin';

export const WIDGET_TIMESTAMP_SKEW_SECONDS = 300;
const MAX_EPOCH_SECONDS = 100_000_000_000;
const DELIMITER_PATTERN = /[|\r\n]/;
const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const HEX_SHA256_PATTERN = /^[0-9a-fA-F]{64}$/;
const BASE64_SHA256_PATTERN = /^[A-Za-z0-9+/]{43}=$/;

const optionalEmailSchema = z.email({ error: 'Email không đúng định dạng.' });

const hostOriginSchema = z
  .string()
  .refine((value) => !DELIMITER_PATTERN.test(value))
  .transform((value) => value.trim())
  .refine((value) => value.length > 0);

const delimiterFreeStringFieldSchema = z.preprocess(
  (value) => (value === undefined || value === null ? '' : value),
  z
    .string({ error: 'Dữ liệu xác thực chứa ký tự không hợp lệ.' })
    .refine((value) => !DELIMITER_PATTERN.test(value), {
      error: 'Dữ liệu xác thực chứa ký tự không hợp lệ.',
    })
    .transform((value) => value.trim())
);

const widgetSsoPayloadSchema = z
  .object(
    {
      widgetApiKey: delimiterFreeStringFieldSchema,
      externalMemberId: delimiterFreeStringFieldSchema,
      email: delimiterFreeStringFieldSchema.transform((value) => value.toLowerCase()),
      phoneNumber: delimiterFreeStringFieldSchema,
      fullName: delimiterFreeStringFieldSchema,
      originDomain: delimiterFreeStringFieldSchema,
      nonce: delimiterFreeStringFieldSchema,
      signature: delimiterFreeStringFieldSchema,
      timestamp: z
        .int({ error: 'Mốc thời gian xác thực không hợp lệ.' })
        .min(1, { error: 'Mốc thời gian xác thực không hợp lệ.' })
        .max(MAX_EPOCH_SECONDS, { error: 'Mốc thời gian xác thực không hợp lệ.' }),
    },
    { error: 'Dữ liệu xác thực không hợp lệ.' }
  )
  .superRefine((data, ctx) => {
    if (!data.widgetApiKey || !data.signature || !data.originDomain) {
      ctx.addIssue({
        code: 'custom',
        message: 'Thiếu thông tin xác thực tích hợp.',
      });
      return;
    }

    if (!data.externalMemberId || data.externalMemberId.length > 128) {
      ctx.addIssue({
        code: 'custom',
        path: ['externalMemberId'],
        message: 'Mã thành viên không hợp lệ.',
      });
      return;
    }

    if (!data.fullName || data.fullName.length > 150) {
      ctx.addIssue({
        code: 'custom',
        path: ['fullName'],
        message: 'Họ và tên khách hàng không hợp lệ.',
      });
      return;
    }

    if (!data.email && !data.phoneNumber) {
      ctx.addIssue({
        code: 'custom',
        message: 'Cần cung cấp ít nhất email hoặc số điện thoại.',
      });
      return;
    }

    if (data.email && !optionalEmailSchema.safeParse(data.email).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['email'],
        message: 'Email không đúng định dạng.',
      });
      return;
    }

    if (!NONCE_PATTERN.test(data.nonce)) {
      ctx.addIssue({
        code: 'custom',
        path: ['nonce'],
        message: 'Mã phiên xác thực không hợp lệ.',
      });
    }
  });

export type VerifiedWidgetSsoPayload = Omit<z.infer<typeof widgetSsoPayloadSchema>, 'signature'>;

export type WidgetBridgeFields = Omit<VerifiedWidgetSsoPayload, 'originDomain' | 'nonce'>;

export interface VerifyWidgetSsoInput {
  hostOrigin: unknown;
  payload: unknown;
  expectedWidgetApiKey: string;
  widgetSecretKey: string;
  allowedOrigins: readonly string[];
  nowSec?: number;
}

export type WidgetSsoFailureCode =
  | 'WIDGET_VALIDATION_FAILED'
  | 'WIDGET_KEY_INVALID'
  | 'WIDGET_ORIGIN_UNTRUSTED'
  | 'WIDGET_SIGNATURE_EXPIRED'
  | 'WIDGET_SIGNATURE_INVALID';

export type VerifyWidgetSsoResult =
  | {
      ok: true;
      normalized: VerifiedWidgetSsoPayload;
      bridgeSignature: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403;
      errorCode: WidgetSsoFailureCode;
      message: string;
    };

function validationFailed(message: string): VerifyWidgetSsoResult {
  return {
    ok: false,
    status: 400,
    errorCode: 'WIDGET_VALIDATION_FAILED',
    message,
  };
}

/**
 * Builds the 8-field Business canonical HMAC string:
 * `widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp|originDomain|nonce`
 */
export function buildWidgetBusinessCanonicalString(payload: VerifiedWidgetSsoPayload): string {
  return [
    payload.widgetApiKey,
    payload.externalMemberId,
    payload.email,
    payload.phoneNumber,
    payload.fullName,
    String(payload.timestamp),
    payload.originDomain,
    payload.nonce,
  ].join('|');
}

/**
 * Builds the 6-field backend bridge canonical HMAC string:
 * `widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp`
 */
export function buildWidgetBridgeCanonicalString(fields: WidgetBridgeFields): string {
  return [
    fields.widgetApiKey,
    fields.externalMemberId,
    fields.email,
    fields.phoneNumber,
    fields.fullName,
    String(fields.timestamp),
  ].join('|');
}

/**
 * Signs the 6-field backend bridge payload using HMAC-SHA256 hex digest.
 */
export function signWidgetBridgePayload(
  fields: WidgetBridgeFields,
  widgetSecretKey: string
): string {
  const canonical = buildWidgetBridgeCanonicalString(fields);
  return createHmac('sha256', Buffer.from(widgetSecretKey, 'utf8'))
    .update(canonical, 'utf8')
    .digest('hex');
}

/**
 * Verifies an HMAC-SHA256 signature encoded as 64-char hex or 44-char standard Base64
 * in constant time.
 */
export function verifyWidgetHmacSignature(
  canonicalPayload: string,
  widgetSecretKey: string,
  providedSignature: string
): boolean {
  const trimmed = providedSignature.trim();
  if (!trimmed) {
    return false;
  }

  const expectedDigest = createHmac('sha256', Buffer.from(widgetSecretKey, 'utf8'))
    .update(canonicalPayload, 'utf8')
    .digest();

  if (HEX_SHA256_PATTERN.test(trimmed)) {
    const providedDigest = Buffer.from(trimmed, 'hex');
    return (
      providedDigest.length === expectedDigest.length &&
      timingSafeEqual(providedDigest, expectedDigest)
    );
  }

  if (BASE64_SHA256_PATTERN.test(trimmed)) {
    const expectedBase64Buffer = Buffer.from(expectedDigest.toString('base64'), 'utf8');
    const providedBase64Buffer = Buffer.from(trimmed, 'utf8');
    return (
      providedBase64Buffer.length === expectedBase64Buffer.length &&
      timingSafeEqual(providedBase64Buffer, expectedBase64Buffer)
    );
  }

  return false;
}

/**
 * Validates and normalizes a Widget SSO payload, checks host/origin trust and
 * `+-300s` timestamp skew, verifies the 8-field Business HMAC in constant time,
 * and produces the re-signed 6-field backend bridge signature.
 */
export function verifyWidgetSsoRequestPayload(input: VerifyWidgetSsoInput): VerifyWidgetSsoResult {
  const parsedHostOrigin = hostOriginSchema.safeParse(input.hostOrigin);
  if (!parsedHostOrigin.success) {
    return validationFailed('Dữ liệu nguồn tích hợp không hợp lệ.');
  }

  const parsedPayload = widgetSsoPayloadSchema.safeParse(input.payload);
  if (!parsedPayload.success) {
    return validationFailed(
      parsedPayload.error.issues[0]?.message ?? 'Dữ liệu xác thực không hợp lệ.'
    );
  }

  const {
    widgetApiKey,
    externalMemberId,
    email,
    phoneNumber,
    fullName,
    originDomain: rawOriginDomain,
    nonce,
    signature,
    timestamp: rawTimestamp,
  } = parsedPayload.data;

  if (widgetApiKey !== input.expectedWidgetApiKey) {
    return {
      ok: false,
      status: 401,
      errorCode: 'WIDGET_KEY_INVALID',
      message: 'Mã tích hợp không hợp lệ. Vui lòng kiểm tra lại cấu hình.',
    };
  }

  const normalizedHostOrigin = normalizeWidgetOrigin(parsedHostOrigin.data);
  const normalizedPayloadOrigin = normalizeWidgetOrigin(rawOriginDomain);

  if (
    !normalizedHostOrigin ||
    !normalizedPayloadOrigin ||
    normalizedHostOrigin !== normalizedPayloadOrigin ||
    !input.allowedOrigins.includes(normalizedHostOrigin)
  ) {
    return {
      ok: false,
      status: 403,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
      message:
        'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.',
    };
  }

  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - rawTimestamp) > WIDGET_TIMESTAMP_SKEW_SECONDS) {
    return {
      ok: false,
      status: 401,
      errorCode: 'WIDGET_SIGNATURE_EXPIRED',
      message: 'Phiên làm việc đã hết hạn. Vui lòng tải lại trang hoặc xác thực bằng mã OTP.',
    };
  }

  const normalized: VerifiedWidgetSsoPayload = {
    widgetApiKey,
    externalMemberId,
    email,
    phoneNumber,
    fullName,
    timestamp: rawTimestamp,
    originDomain: normalizedPayloadOrigin,
    nonce,
  };

  const canonical8 = buildWidgetBusinessCanonicalString(normalized);
  if (!verifyWidgetHmacSignature(canonical8, input.widgetSecretKey, signature)) {
    return {
      ok: false,
      status: 401,
      errorCode: 'WIDGET_SIGNATURE_INVALID',
      message:
        'Chữ ký bảo mật không hợp lệ hoặc dữ liệu đã bị sửa đổi. Vui lòng xác thực bằng mã OTP.',
    };
  }

  return {
    ok: true,
    normalized,
    bridgeSignature: signWidgetBridgePayload(normalized, input.widgetSecretKey),
  };
}
