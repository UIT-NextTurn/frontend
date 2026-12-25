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

export interface WidgetBridgeFields {
  widgetApiKey: string;
  externalMemberId: string;
  email: string;
  phoneNumber: string;
  fullName: string;
  timestamp: number;
  originDomain: string;
}

export interface VerifiedWidgetSsoPayload extends WidgetBridgeFields {
  nonce: string;
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStringField(
  record: Record<string, unknown>,
  key: string
): { ok: true; value: string } | { ok: false } {
  const raw = record[key];
  if (raw === undefined || raw === null) {
    return { ok: true, value: '' };
  }
  if (typeof raw !== 'string' || DELIMITER_PATTERN.test(raw)) {
    return { ok: false };
  }
  return { ok: true, value: raw.trim() };
}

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
 * Builds the 7-field backend bridge canonical HMAC string:
 * `widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp|originDomain`
 */
export function buildWidgetBridgeCanonicalString(fields: WidgetBridgeFields): string {
  return [
    fields.widgetApiKey,
    fields.externalMemberId,
    fields.email,
    fields.phoneNumber,
    fields.fullName,
    String(fields.timestamp),
    fields.originDomain,
  ].join('|');
}

/**
 * Signs the 7-field backend bridge payload using HMAC-SHA256 hex digest.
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
 * and produces the re-signed 7-field backend bridge signature.
 */
export function verifyWidgetSsoRequestPayload(input: VerifyWidgetSsoInput): VerifyWidgetSsoResult {
  if (
    typeof input.hostOrigin !== 'string' ||
    DELIMITER_PATTERN.test(input.hostOrigin) ||
    !input.hostOrigin.trim()
  ) {
    return validationFailed('Dữ liệu nguồn tích hợp không hợp lệ.');
  }

  if (!isRecord(input.payload)) {
    return validationFailed('Dữ liệu xác thực không hợp lệ.');
  }

  const widgetApiKeyField = readStringField(input.payload, 'widgetApiKey');
  const memberIdField = readStringField(input.payload, 'externalMemberId');
  const emailField = readStringField(input.payload, 'email');
  const phoneField = readStringField(input.payload, 'phoneNumber');
  const fullNameField = readStringField(input.payload, 'fullName');
  const originField = readStringField(input.payload, 'originDomain');
  const nonceField = readStringField(input.payload, 'nonce');
  const signatureField = readStringField(input.payload, 'signature');

  if (
    !widgetApiKeyField.ok ||
    !memberIdField.ok ||
    !emailField.ok ||
    !phoneField.ok ||
    !fullNameField.ok ||
    !originField.ok ||
    !nonceField.ok ||
    !signatureField.ok
  ) {
    return validationFailed('Dữ liệu xác thực chứa ký tự không hợp lệ.');
  }

  const widgetApiKey = widgetApiKeyField.value;
  const externalMemberId = memberIdField.value;
  const email = emailField.value.toLowerCase();
  const phoneNumber = phoneField.value;
  const fullName = fullNameField.value;
  const rawOriginDomain = originField.value;
  const nonce = nonceField.value;
  const signature = signatureField.value;
  const rawTimestamp = input.payload.timestamp;

  if (!widgetApiKey || !signature || !rawOriginDomain) {
    return validationFailed('Thiếu thông tin xác thực tích hợp.');
  }

  if (!externalMemberId || externalMemberId.length > 128) {
    return validationFailed('Mã thành viên không hợp lệ.');
  }

  if (!fullName || fullName.length > 150) {
    return validationFailed('Họ và tên khách hàng không hợp lệ.');
  }

  if (!email && !phoneNumber) {
    return validationFailed('Cần cung cấp ít nhất email hoặc số điện thoại.');
  }

  if (email && !optionalEmailSchema.safeParse(email).success) {
    return validationFailed('Email không đúng định dạng.');
  }

  if (!NONCE_PATTERN.test(nonce)) {
    return validationFailed('Mã phiên xác thực không hợp lệ.');
  }

  if (
    typeof rawTimestamp !== 'number' ||
    !Number.isSafeInteger(rawTimestamp) ||
    rawTimestamp <= 0 ||
    rawTimestamp > MAX_EPOCH_SECONDS
  ) {
    return validationFailed('Mốc thời gian xác thực không hợp lệ.');
  }

  if (widgetApiKey !== input.expectedWidgetApiKey) {
    return {
      ok: false,
      status: 401,
      errorCode: 'WIDGET_KEY_INVALID',
      message: 'Mã tích hợp không hợp lệ. Vui lòng kiểm tra lại cấu hình.',
    };
  }

  const normalizedHostOrigin = normalizeWidgetOrigin(input.hostOrigin);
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
