'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Clock, Mail, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import {
  CustomerAuthApiError,
  type EmailOtpSendPayload,
  type EmailOtpSendResult,
  type EmailOtpVerifyPayload,
  sendCustomerOtp,
  verifyCustomerOtp,
} from '@/features/customer-auth/customer-otp-client';
import {
  CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
  CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS,
  CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS,
  CUSTOMER_OTP_MAX_ATTEMPTS,
  customerEmailSchema,
  customerOtpCodeSchema,
  type CustomerSessionPublic,
} from '@/features/customer-auth/customer-otp.schema';
import { cn } from '@/lib/utils';

export type EmailOtpSheetPurpose =
  'session' | 'delegated' | 'qr_reveal' | 'delegated_manage' | 'account';

export type EmailOtpSheetPresentation = 'modal' | 'inline';

export interface EmailOtpSheetProps {
  open: boolean;
  tenantCode: string;
  purpose?: EmailOtpSheetPurpose;
  presentation?: EmailOtpSheetPresentation;
  initialEmail?: string;
  emailLocked?: boolean;
  disallowedEmail?: string;
  title?: string;
  description?: string;
  onClose?: () => void;
  onVerified: (session: CustomerSessionPublic, verifiedOtpCode?: string) => void | Promise<void>;
  onSendOtp?: (payload: EmailOtpSendPayload) => Promise<EmailOtpSendResult>;
  onVerifyOtp?: (payload: EmailOtpVerifyPayload) => Promise<CustomerSessionPublic>;
}

const PURPOSE_COPY: Record<EmailOtpSheetPurpose, { title: string; description: string }> = {
  session: {
    title: 'Xác minh email để giữ chỗ',
    description: 'Nhập mã xác minh 6 chữ số được gửi tới email của bạn.',
  },
  delegated: {
    title: 'Xác minh email người nhận',
    description: 'Nhập mã xác minh 6 chữ số gửi tới email của người nhận lịch hẹn.',
  },
  qr_reveal: {
    title: 'Xác minh để hiện mã QR',
    description: 'Nhập mã xác minh 6 chữ số được gửi tới email đã đặt lịch.',
  },
  delegated_manage: {
    title: 'Cần xác minh từ người nhận',
    description:
      'Lịch hẹn này thuộc người nhận. Nhập mã 6 chữ số gửi tới email người nhận để thay đổi.',
  },
  account: {
    title: 'Xác minh email để tiếp tục',
    description:
      'Nhập mã xác minh 6 chữ số được gửi tới email của bạn để xem lịch hẹn trên thiết bị này.',
  },
};

const OTP_COOLDOWN_STORAGE_KEY = 'nextturn:customer-otp-cooldowns';
const emailOtpCooldownMap = new Map<string, number>();

function buildCooldownKey(tenantCode: string, email: string): string | null {
  const normalizedTenant = tenantCode.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedTenant || !normalizedEmail) {
    return null;
  }
  return `${normalizedTenant}:${normalizedEmail}`;
}

function readStoredCooldownMap(): Record<string, number> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.sessionStorage.getItem(OTP_COOLDOWN_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeStoredCooldownMap(entries: Record<string, number>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (Object.keys(entries).length === 0) {
      window.sessionStorage.removeItem(OTP_COOLDOWN_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(OTP_COOLDOWN_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage write errors in restricted iframe/privacy contexts.
  }
}

function readCooldownUntilMs(tenantCode: string, email: string, nowMs: number): number | null {
  const key = buildCooldownKey(tenantCode, email);
  if (!key) {
    return null;
  }

  let untilMs = emailOtpCooldownMap.get(key);
  if (untilMs === undefined) {
    const stored = readStoredCooldownMap();
    if (typeof stored[key] === 'number') {
      untilMs = stored[key];
      emailOtpCooldownMap.set(key, untilMs);
    }
  }

  if (untilMs === undefined) {
    return null;
  }

  if (untilMs <= nowMs) {
    clearCooldownUntilMs(tenantCode, email);
    return null;
  }

  return untilMs;
}

function writeCooldownUntilMs(tenantCode: string, email: string, untilMs: number): void {
  const key = buildCooldownKey(tenantCode, email);
  if (!key) {
    return;
  }

  emailOtpCooldownMap.set(key, untilMs);
  const stored = readStoredCooldownMap();
  stored[key] = untilMs;
  writeStoredCooldownMap(stored);
}

function clearCooldownUntilMs(tenantCode: string, email: string): void {
  const key = buildCooldownKey(tenantCode, email);
  if (!key) {
    return;
  }

  emailOtpCooldownMap.delete(key);
  const stored = readStoredCooldownMap();
  if (key in stored) {
    delete stored[key];
    writeStoredCooldownMap(stored);
  }
}

function computeRemainingCooldownSeconds(cooldownUntilMs: number | null, nowMs: number): number {
  if (cooldownUntilMs === null) {
    return 0;
  }
  const remainingMs = cooldownUntilMs - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

/**
 * Clears all persisted Email OTP resend cooldown deadlines (used when clearing
 * customer device state via `Xóa thiết bị này` and by unit tests).
 */
export function resetEmailOtpCooldownStore(): void {
  emailOtpCooldownMap.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(OTP_COOLDOWN_STORAGE_KEY);
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
  }
}

function formatCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = String(Math.floor(safeSeconds / 60)).padStart(2, '0');
  const seconds = String(safeSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

interface EmailOtpSheetContentProps {
  tenantCode: string;
  purpose: EmailOtpSheetPurpose;
  presentation: EmailOtpSheetPresentation;
  initialEmail: string;
  emailLocked: boolean;
  disallowedEmail?: string;
  title?: string;
  description?: string;
  onClose?: () => void;
  onVerified: (session: CustomerSessionPublic, verifiedOtpCode?: string) => void | Promise<void>;
  onSendOtp: (payload: EmailOtpSendPayload) => Promise<EmailOtpSendResult>;
  onVerifyOtp: (payload: EmailOtpVerifyPayload) => Promise<CustomerSessionPublic>;
}

const otpFormSchema = z.object({
  otpCode: customerOtpCodeSchema,
});

type EmailFormValues = { email: string };
type OtpFormValues = z.infer<typeof otpFormSchema>;

function EmailOtpSheetContent({
  tenantCode,
  purpose,
  presentation,
  initialEmail,
  emailLocked,
  disallowedEmail,
  title,
  description,
  onClose,
  onVerified,
  onSendOtp,
  onVerifyOtp,
}: EmailOtpSheetContentProps) {
  const titleId = useId();
  const errorAlertId = useId();
  const previousStepRef = useRef<'email' | 'verify'>('email');

  const [step, setStep] = useState<'email' | 'verify'>('email');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [, setCooldownRevision] = useState<number>(0);
  const [expirySeconds, setExpirySeconds] = useState<number>(CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number>(CUSTOMER_OTP_MAX_ATTEMPTS);
  const [lockedEmail24h, setLockedEmail24h] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const normalizedDisallowedEmail = disallowedEmail?.trim().toLowerCase() || null;

  const emailFormSchema = useMemo(
    () =>
      z.object({ email: customerEmailSchema }).superRefine((values, ctx) => {
        if (normalizedDisallowedEmail && values.email === normalizedDisallowedEmail) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['email'],
            message: 'Email người nhận phải khác email phiên hiện tại.',
          });
        }
      }),
    [normalizedDisallowedEmail]
  );

  const emailForm = useForm<EmailFormValues>({
    resolver: zodResolver(emailFormSchema),
    defaultValues: { email: initialEmail },
  });

  const otpForm = useForm<OtpFormValues>({
    resolver: zodResolver(otpFormSchema),
    defaultValues: { otpCode: '' },
  });

  const email = useWatch({ control: emailForm.control, name: 'email' }) ?? '';
  const isSending = emailForm.formState.isSubmitting;
  const isVerifying = otpForm.formState.isSubmitting;

  const normalizedDraftEmail = email.trim().toLowerCase();
  const isDisallowedDraftEmail =
    normalizedDisallowedEmail !== null && normalizedDraftEmail === normalizedDisallowedEmail;
  const activeCooldownUntilMs = isDisallowedDraftEmail
    ? null
    : readCooldownUntilMs(tenantCode, normalizedDraftEmail, nowMs);
  const activeCooldownSeconds = computeRemainingCooldownSeconds(activeCooldownUntilMs, nowMs);

  useEffect(() => {
    if (activeCooldownUntilMs === null) {
      return undefined;
    }

    const syncClock = () => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      if (currentNow >= activeCooldownUntilMs) {
        clearCooldownUntilMs(tenantCode, normalizedDraftEmail);
        setCooldownRevision((prev) => prev + 1);
      }
    };

    const timer = window.setInterval(syncClock, 1000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', syncClock);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', syncClock);
    };
  }, [activeCooldownUntilMs, tenantCode, normalizedDraftEmail]);

  useEffect(() => {
    if (step !== 'verify' || expirySeconds <= 0) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setExpirySeconds((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step, expirySeconds]);

  useEffect(() => {
    if (previousStepRef.current === step) {
      return;
    }
    previousStepRef.current = step;
    if (step === 'verify') {
      otpForm.setFocus('otpCode');
    } else {
      emailForm.setFocus('email');
    }
  }, [step, emailForm, otpForm]);

  const copy = PURPOSE_COPY[purpose];
  const resolvedTitle = title ?? copy.title;
  const resolvedDescription = description ?? copy.description;
  const isCurrentEmailLocked24h =
    lockedEmail24h !== null && lockedEmail24h === normalizedDraftEmail;
  const codeExpired = step === 'verify' && expirySeconds <= 0;
  const expiryAlertText =
    codeExpired && !isCurrentEmailLocked24h && attemptsRemaining > 0
      ? 'Mã xác minh đã hết hiệu lực sau 5 phút. Vui lòng yêu cầu gửi mã mới.'
      : null;
  const activeFieldError =
    step === 'email'
      ? emailForm.formState.errors.email?.message
      : otpForm.formState.errors.otpCode?.message;
  const displayedError = activeFieldError ?? errorText ?? expiryAlertText;

  function applyCooldownForEmail(targetEmail: string, seconds: number): void {
    const safeSeconds = Math.max(1, Math.ceil(seconds));
    const currentNow = Date.now();
    writeCooldownUntilMs(tenantCode, targetEmail, currentNow + safeSeconds * 1000);
    setNowMs(currentNow);
    setCooldownRevision((prev) => prev + 1);
  }

  async function onSendValid(values: EmailFormValues): Promise<void> {
    if (isCurrentEmailLocked24h || activeCooldownSeconds > 0) {
      return;
    }

    const normalizedEmail = values.email;
    emailForm.setValue('email', normalizedEmail, { shouldValidate: false });
    setErrorText(null);

    try {
      const result = await onSendOtp({ tenantCode, email: normalizedEmail });
      setStep('verify');
      otpForm.reset({ otpCode: '' });
      setExpirySeconds(result.expiresInSeconds || CUSTOMER_OTP_DEFAULT_EXPIRY_SECONDS);
      applyCooldownForEmail(
        normalizedEmail,
        result.resendCooldownSeconds || CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS
      );
      setAttemptsRemaining(CUSTOMER_OTP_MAX_ATTEMPTS);
    } catch (error) {
      if (error instanceof CustomerAuthApiError) {
        if (error.errorCode === 'AUTH_018') {
          setLockedEmail24h(normalizedEmail);
        } else if (error.status === 429) {
          const retrySeconds =
            error.retryAfterSeconds !== undefined && error.retryAfterSeconds > 0
              ? error.retryAfterSeconds
              : CUSTOMER_OTP_DEFAULT_COOLDOWN_SECONDS;
          applyCooldownForEmail(normalizedEmail, retrySeconds);
        }
        if (error.fieldErrors?.email) {
          emailForm.setError('email', { type: 'server', message: error.fieldErrors.email });
          if (step !== 'email') {
            setErrorText(error.fieldErrors.email);
          }
        } else {
          setErrorText(error.message);
        }
      } else {
        setErrorText('Không thể gửi mã xác minh lúc này. Vui lòng thử lại sau.');
      }
    }
  }

  async function onVerifyValid(values: OtpFormValues): Promise<void> {
    if (codeExpired || attemptsRemaining <= 0) {
      return;
    }

    const verifiedEmail = emailForm.getValues('email').trim().toLowerCase();
    setErrorText(null);

    try {
      const session = await onVerifyOtp({
        tenantCode,
        email: verifiedEmail,
        otp: values.otpCode,
      });
      await onVerified(session, values.otpCode);
    } catch (error) {
      if (error instanceof CustomerAuthApiError) {
        if (error.status === 503) {
          setErrorText(error.message || CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
        } else if (error.errorCode === 'AUTH_014') {
          setExpirySeconds(0);
          setErrorText(error.message);
        } else if (error.errorCode === 'AUTH_015') {
          setAttemptsRemaining(0);
          setErrorText(error.message);
        } else if (error.errorCode === 'AUTH_013') {
          setAttemptsRemaining((prev) =>
            error.remainingAttempts !== undefined ? error.remainingAttempts : Math.max(0, prev - 1)
          );
          setErrorText(error.message);
        } else if (error.fieldErrors?.otp) {
          otpForm.setError('otpCode', { type: 'server', message: error.fieldErrors.otp });
        } else {
          setErrorText(error.message);
        }
      } else {
        setErrorText(CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE);
      }
    }
  }

  function handleChangeEmail(): void {
    if (emailLocked || isSending || isVerifying) {
      return;
    }
    setStep('email');
    otpForm.reset({ otpCode: '' });
    emailForm.clearErrors();
    setErrorText(null);
  }

  const resendLabel = isCurrentEmailLocked24h
    ? 'Đã đạt giới hạn 5 lần/24 giờ'
    : activeCooldownSeconds > 0
      ? `Gửi lại mã sau ${activeCooldownSeconds} giây`
      : 'Gửi lại mã xác minh';

  const innerContent = (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-nt-tenant-brand-ink"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            {presentation === 'modal' ? (
              <DialogTitle className="text-base font-bold leading-snug text-nt-ink">
                {resolvedTitle}
              </DialogTitle>
            ) : (
              <h2 id={titleId} className="text-base font-bold leading-snug text-nt-ink">
                {resolvedTitle}
              </h2>
            )}
          </div>
          {presentation === 'modal' ? (
            <DialogDescription className="text-sm text-nt-ink-muted">
              {resolvedDescription}
            </DialogDescription>
          ) : (
            <p className="text-sm text-nt-ink-muted">{resolvedDescription}</p>
          )}
        </div>
        {onClose ? (
          presentation === 'modal' ? (
            <DialogCloseButton />
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Đóng"
              onClick={onClose}
              className="h-11 w-11 shrink-0"
            >
              <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </Button>
          )
        ) : null}
      </div>

      {displayedError ? (
        <Alert id={errorAlertId} variant="destructive" className="mb-4">
          <AlertDescription>{displayedError}</AlertDescription>
        </Alert>
      ) : null}

      {step === 'email' ? (
        <form
          onSubmit={emailForm.handleSubmit(onSendValid, () => setErrorText(null))}
          noValidate
          className="space-y-4"
        >
          <FormField
            label="Email nhận mã"
            required
            invalid={Boolean(displayedError)}
            externalDescribedBy={displayedError ? errorAlertId : undefined}
            hint="Mã xác minh 6 chữ số sẽ được gửi qua email và có hiệu lực trong 5 phút."
            controlPrefix={
              <Mail
                className="pointer-events-none absolute top-3.5 left-3.5 h-5 w-5 text-nt-ink-subtle"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            }
          >
            <Input
              type="email"
              autoComplete="email"
              placeholder="khachhang@example.com"
              readOnly={emailLocked}
              disabled={isSending}
              className="min-h-[48px] pl-10"
              {...emailForm.register('email', {
                onChange: () => {
                  setNowMs(Date.now());
                },
              })}
            />
          </FormField>

          <Button
            type="submit"
            size="lg"
            disabled={isSending || isCurrentEmailLocked24h || activeCooldownSeconds > 0}
            className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
          >
            {isSending
              ? 'Đang gửi mã...'
              : activeCooldownSeconds > 0
                ? `Gửi lại mã sau ${activeCooldownSeconds} giây`
                : isCurrentEmailLocked24h
                  ? 'Đã đạt giới hạn 5 lần/24 giờ'
                  : 'Gửi mã xác minh'}
          </Button>
        </form>
      ) : (
        <form
          onSubmit={otpForm.handleSubmit(onVerifyValid, () => setErrorText(null))}
          noValidate
          className="space-y-4"
        >
          <div className="flex items-center justify-between gap-2 rounded-nt-control border border-nt-rule bg-nt-well px-3 py-2">
            <div className="min-w-0">
              <p className="text-xs text-nt-ink-subtle">Mã đã gửi tới email</p>
              <p className="truncate text-sm font-semibold text-nt-ink">{email}</p>
            </div>
            {!emailLocked ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleChangeEmail}
                className="min-h-[44px] shrink-0 px-3 text-nt-tenant-brand-ink"
              >
                Đổi email
              </Button>
            ) : null}
          </div>

          <Controller
            control={otpForm.control}
            name="otpCode"
            render={({ field }) => (
              <FormField
                label="Mã xác minh (6 chữ số)"
                labelAction={
                  <span className="inline-flex items-center gap-1 font-tabular text-xs font-semibold text-nt-ink-muted">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>{formatCountdown(expirySeconds)}</span>
                  </span>
                }
                required
                invalid={Boolean(displayedError)}
                externalDescribedBy={displayedError ? errorAlertId : undefined}
                hint={
                  attemptsRemaining > 0
                    ? `Hiệu lực 5 phút. Còn ${attemptsRemaining} lần thử.`
                    : 'Bạn đã nhập sai mã xác minh 3 lần. Vui lòng yêu cầu mã mới.'
                }
              >
                <Input
                  ref={field.ref}
                  name={field.name}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="123456"
                  value={field.value}
                  disabled={isVerifying}
                  onBlur={field.onBlur}
                  onChange={(event) => {
                    const digitsOnly = event.target.value.replace(/\D/g, '').slice(0, 6);
                    field.onChange(digitsOnly);
                  }}
                  className="min-h-[48px] font-tabular text-center text-lg font-semibold tracking-[0.28em]"
                />
              </FormField>
            )}
          />

          <div className="space-y-2">
            <Button
              type="submit"
              size="lg"
              disabled={isVerifying || codeExpired || attemptsRemaining <= 0}
              className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              {isVerifying ? 'Đang xác nhận...' : 'Xác nhận mã'}
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="default"
              disabled={isSending || activeCooldownSeconds > 0 || isCurrentEmailLocked24h}
              onClick={() => {
                void emailForm.handleSubmit(onSendValid)();
              }}
              className="w-full min-h-[44px]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{resendLabel}</span>
            </Button>
          </div>
        </form>
      )}
    </>
  );

  if (presentation === 'inline') {
    return (
      <div
        role="region"
        aria-labelledby={titleId}
        className={cn(
          'w-full rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-5 text-nt-ink'
        )}
      >
        {innerContent}
      </div>
    );
  }

  return innerContent;
}

/**
 * Reusable, Widget-ready 6-digit Email OTP verification sheet enforcing
 * 60-second resend cooldown, 300-second expiry, 3 verification attempts,
 * 5-sends-per-24-hours backend cap, and fail-closed 503 recovery.
 */
export function EmailOtpSheet({
  open,
  tenantCode,
  purpose = 'session',
  presentation = 'modal',
  initialEmail = '',
  emailLocked = false,
  disallowedEmail,
  title,
  description,
  onClose,
  onVerified,
  onSendOtp = sendCustomerOtp,
  onVerifyOtp = verifyCustomerOtp,
}: EmailOtpSheetProps) {
  const contentKey = `${tenantCode}:${purpose}:${initialEmail}`;

  if (presentation === 'inline') {
    if (!open) {
      return null;
    }

    return (
      <EmailOtpSheetContent
        key={contentKey}
        tenantCode={tenantCode}
        purpose={purpose}
        presentation="inline"
        initialEmail={initialEmail}
        emailLocked={emailLocked}
        disallowedEmail={disallowedEmail}
        title={title}
        description={description}
        onClose={onClose}
        onVerified={onVerified}
        onSendOtp={onSendOtp}
        onVerifyOtp={onVerifyOtp}
      />
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && onClose) {
          onClose();
        }
      }}
    >
      <DialogContent
        align="bottom-sm-center"
        preventClose={!onClose}
        showCloseButton={false}
        overlayClassName="bg-nt-ink/40"
        className="rounded-nt-ticket bg-nt-customer-card p-5"
      >
        {open ? (
          <EmailOtpSheetContent
            key={contentKey}
            tenantCode={tenantCode}
            purpose={purpose}
            presentation="modal"
            initialEmail={initialEmail}
            emailLocked={emailLocked}
            disallowedEmail={disallowedEmail}
            title={title}
            description={description}
            onClose={onClose}
            onVerified={onVerified}
            onSendOtp={onSendOtp}
            onVerifyOtp={onVerifyOtp}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
