/** @jest-environment node */

import {
  CUSTOMER_OTP_DAILY_LIMIT_LOCKOUT_SECONDS,
  extractRetrySecondsFromCooldownMessage,
  extractStructuredRetrySeconds,
  parsePositiveSecondsValue,
  resolveCustomerOtpRetryAfterHeader,
} from './otp-retry-after';

describe('otp-retry-after', () => {
  describe('parsePositiveSecondsValue', () => {
    it('parses positive numbers and digit strings and rejects non-positive or invalid values', () => {
      expect(parsePositiveSecondsValue(42)).toBe(42);
      expect(parsePositiveSecondsValue(12.2)).toBe(13);
      expect(parsePositiveSecondsValue(' 53 ')).toBe(53);
      expect(parsePositiveSecondsValue(0)).toBeNull();
      expect(parsePositiveSecondsValue(-5)).toBeNull();
      expect(parsePositiveSecondsValue(Number.NaN)).toBeNull();
      expect(parsePositiveSecondsValue(Number.POSITIVE_INFINITY)).toBeNull();
      expect(parsePositiveSecondsValue('0')).toBeNull();
      expect(parsePositiveSecondsValue('-10')).toBeNull();
      expect(parsePositiveSecondsValue('abc')).toBeNull();
      expect(parsePositiveSecondsValue(null)).toBeNull();
    });
  });

  describe('extractStructuredRetrySeconds', () => {
    it('reads top-level and nested retryAfterSeconds or cooldownSeconds', () => {
      expect(extractStructuredRetrySeconds({ retryAfterSeconds: 75 })).toBe(75);
      expect(extractStructuredRetrySeconds({ cooldownSeconds: '45' })).toBe(45);
      expect(extractStructuredRetrySeconds({ data: { retryAfterSeconds: 30 } })).toBe(30);
      expect(extractStructuredRetrySeconds({ data: { cooldownSeconds: '53' } })).toBe(53);
      expect(extractStructuredRetrySeconds({ data: { cooldownSeconds: 0 } })).toBeNull();
      expect(extractStructuredRetrySeconds(null)).toBeNull();
      expect(extractStructuredRetrySeconds('invalid')).toBeNull();
    });
  });

  describe('extractRetrySecondsFromCooldownMessage', () => {
    it('extracts structured seconds, English seconds, and Vietnamese giây durations', () => {
      expect(
        extractRetrySecondsFromCooldownMessage({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown active',
          retryAfterSeconds: 75,
        })
      ).toBe('75');

      expect(
        extractRetrySecondsFromCooldownMessage({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 42 seconds before requesting a new code.',
        })
      ).toBe('42');

      expect(
        extractRetrySecondsFromCooldownMessage({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 28 giây trước khi yêu cầu mã mới.',
        })
      ).toBe('28');

      expect(
        extractRetrySecondsFromCooldownMessage({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Please wait 0 seconds.',
        })
      ).toBeNull();

      expect(
        extractRetrySecondsFromCooldownMessage({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Cooldown active',
        })
      ).toBeNull();
    });
  });

  describe('resolveCustomerOtpRetryAfterHeader', () => {
    it('returns at least 86400 seconds for AUTH_018 regardless of Retry-After: 5', () => {
      const payload = {
        success: false,
        errorCode: 'AUTH_018',
        message: 'Daily limit of 5 verification codes reached.',
      };

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload,
          retryAfterHeader: '5',
        })
      ).toBe(String(CUSTOMER_OTP_DAILY_LIMIT_LOCKOUT_SECONDS));

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload,
          retryAfterHeader: null,
        })
      ).toBe(String(CUSTOMER_OTP_DAILY_LIMIT_LOCKOUT_SECONDS));

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload,
          retryAfterHeader: '90000',
        })
      ).toBe('90000');
    });

    it('returns max(header, payload) for AUTH_017 and falls back to 60 only when neither is positive', () => {
      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Please wait 42 seconds before requesting a new verification code.',
          },
          retryAfterHeader: '5',
        })
      ).toBe('42');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Please wait 3 seconds before requesting a new verification code.',
          },
          retryAfterHeader: '5',
        })
      ).toBe('5');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Cooldown active',
            data: { cooldownSeconds: 50 },
          },
          retryAfterHeader: '5',
        })
      ).toBe('50');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Cooldown active',
          },
          retryAfterHeader: '5',
        })
      ).toBe('5');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Cooldown active',
          },
          retryAfterHeader: null,
        })
      ).toBe('60');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'AUTH_017',
            message: 'Cooldown active',
          },
          retryAfterHeader: '0',
        })
      ).toBe('60');
    });

    it('keeps positive Retry-After on generic HTTP 429 and falls back to payload or 60 when absent', () => {
      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'SYS_005',
            message: 'Too many requests. Please wait 35 seconds.',
          },
          retryAfterHeader: '5',
        })
      ).toBe('5');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'SYS_005',
            message: 'Too many requests. Please wait 35 seconds.',
          },
          retryAfterHeader: null,
        })
      ).toBe('35');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 429,
          payload: {
            success: false,
            errorCode: 'SYS_005',
            message: 'Too many requests.',
          },
          retryAfterHeader: null,
        })
      ).toBe('60');
    });

    it('preserves Retry-After header unchanged on non-429 responses', () => {
      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 503,
          payload: {
            success: false,
            errorCode: 'SYS_001',
            message: 'Service unavailable',
          },
          retryAfterHeader: '30',
        })
      ).toBe('30');

      expect(
        resolveCustomerOtpRetryAfterHeader({
          upstreamStatus: 400,
          payload: {
            success: false,
            errorCode: 'SYS_002',
            message: 'Validation failed',
          },
          retryAfterHeader: null,
        })
      ).toBeNull();
    });
  });
});
