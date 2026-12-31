'use client';

import { Download, QrCode, ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { EmailOtpSheet, type EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import { AppointmentApiError, revealAppointmentQr } from './appointment-api';
import { AppointmentPhoneVerificationForm } from './appointment-phone-verification-form';
import type { AppointmentPresentation } from './appointment.schema';

export interface AppointmentQrRevealProps {
  tenantSlug: string;
  appointmentCode: string;
  hasCustomerEmail: boolean;
  immediateReveal?: boolean;
  presentation?: AppointmentPresentation;
  onSendOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

type RevealMode = 'idle' | 'otp' | 'phone';

interface QrPalette {
  surface: string;
  ink: string;
}

const QR_SIZE = 180;
const EMAIL_FALLBACK_NOTICE =
  'Chưa thể hiện mã bằng email. Vui lòng xác minh bằng số điện thoại đã đặt lịch.';
const DOWNLOAD_ERROR_MESSAGE = 'Không thể tải xuống mã QR SVG. Vui lòng thử lại.';

function toHexColor(red: number, green: number, blue: number): string {
  return '#' + [red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('');
}

function readCssHexToken(tokenName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
  return raw.startsWith('#') ? raw : fallback;
}

function resolveQrPalette(): QrPalette {
  return {
    surface: readCssHexToken('--nt-surface', toHexColor(255, 255, 255)),
    ink: readCssHexToken('--nt-ink', toHexColor(19, 34, 29)),
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function sanitizeFileSegment(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'booking';
}

export function getAppointmentQrFileName(appointmentCode: string): string {
  return `nextturn-qr-${sanitizeFileSegment(appointmentCode)}.svg`;
}

export function buildStandaloneQrSvgMarkup(svgElement: SVGSVGElement, label: string): string {
  const width = svgElement.getAttribute('width') ?? String(QR_SIZE);
  const height = svgElement.getAttribute('height') ?? String(QR_SIZE);
  const viewBox = svgElement.getAttribute('viewBox') ?? `0 0 ${width} ${height}`;
  const innerMarkup = svgElement.innerHTML;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${escapeXml(width)}" height="${escapeXml(height)}" viewBox="${escapeXml(viewBox)}" role="img" aria-label="${escapeXml(label)}">`,
    innerMarkup,
    '</svg>',
  ].join('');
}

function triggerSvgDownload(svgMarkup: string, fileName: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ tạo tệp tải xuống.');
  }

  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';

  try {
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Memory-only QR reveal. The token starts blurred behind `Xác minh để hiện mã`
 * and is kept only in React state after a server-authorized reveal; it is never
 * written to `localStorage`, `sessionStorage`, a cookie, or the URL.
 */
export function AppointmentQrReveal({
  tenantSlug,
  appointmentCode,
  hasCustomerEmail,
  immediateReveal = true,
  presentation = 'web',
  onSendOtp,
  onVerifyOtp,
}: AppointmentQrRevealProps) {
  const [mode, setMode] = useState<RevealMode>('idle');
  const [qrToken, setQrToken] = useState<string | null>(null);
  const [isRevealing, setIsRevealing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const qrSvgRef = useRef<SVGSVGElement | null>(null);
  const palette = useMemo(() => resolveQrPalette(), []);

  const qrLabel = `Mã QR tiếp đón ${appointmentCode}`;

  function handleDownloadSvg(): void {
    setDownloadError(null);
    const svgElement = qrSvgRef.current;
    if (!svgElement) {
      setDownloadError(DOWNLOAD_ERROR_MESSAGE);
      return;
    }

    try {
      const svgMarkup = buildStandaloneQrSvgMarkup(svgElement, qrLabel);
      triggerSvgDownload(svgMarkup, getAppointmentQrFileName(appointmentCode));
    } catch {
      setDownloadError(DOWNLOAD_ERROR_MESSAGE);
    }
  }

  async function reveal(customerPhone?: string, fromOtp = false): Promise<void> {
    setIsRevealing(true);
    setErrorText(null);
    try {
      const token = await revealAppointmentQr({
        tenantSlug,
        appointmentCode,
        ...(customerPhone ? { customerPhone } : {}),
      });
      setQrToken(token);
      setMode('idle');
    } catch (error) {
      if (
        error instanceof AppointmentApiError &&
        error.status === 401 &&
        error.requiresVerification
      ) {
        if (fromOtp || (!customerPhone && !hasCustomerEmail)) {
          setMode('phone');
          setErrorText(fromOtp ? EMAIL_FALLBACK_NOTICE : null);
          return;
        }
        if (!customerPhone) {
          setMode('otp');
          return;
        }
        setMode('phone');
        return;
      }

      if (fromOtp) {
        setMode('idle');
      }

      setErrorText(
        error instanceof AppointmentApiError
          ? error.message
          : 'Không thể hiện mã QR lúc này. Vui lòng thử lại sau.'
      );
    } finally {
      setIsRevealing(false);
    }
  }

  function handlePrimaryAction(): void {
    if (isRevealing) {
      return;
    }
    if (immediateReveal) {
      void reveal();
      return;
    }
    setMode(hasCustomerEmail ? 'otp' : 'phone');
  }

  if (qrToken) {
    return (
      <div
        data-presentation={presentation}
        className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4"
      >
        <div className="flex items-center gap-2">
          <QrCode
            className="h-5 w-5 text-nt-tenant-brand-ink"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <h2 className="text-sm font-bold text-nt-ink">Mã QR tiếp đón</h2>
        </div>
        <div
          data-testid="appointment-qr-graphic"
          className="flex justify-center rounded-nt-control border border-nt-rule bg-nt-surface p-4"
        >
          <QRCodeSVG
            ref={qrSvgRef}
            value={qrToken}
            size={QR_SIZE}
            level="M"
            includeMargin
            bgColor={palette.surface}
            fgColor={palette.ink}
            title={qrLabel}
          />
        </div>
        <p
          data-testid="appointment-qr-token"
          className="break-all rounded-nt-control border border-nt-rule bg-nt-well px-3 py-2 text-center font-mono text-xs font-semibold text-nt-ink"
        >
          {qrToken}
        </p>
        {downloadError ? (
          <Alert variant="destructive">
            <AlertDescription>{downloadError}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="default"
          onClick={handleDownloadSvg}
          className="w-full min-h-[48px]"
        >
          <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          Tải mã QR (SVG)
        </Button>
        <p className="text-xs text-nt-ink-subtle">
          Mã QR chỉ hiển thị trong phiên này và không được lưu trên thiết bị.
        </p>
      </div>
    );
  }

  return (
    <div
      data-presentation={presentation}
      className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4"
    >
      <div className="flex items-center gap-2">
        <QrCode className="h-5 w-5 text-nt-tenant-brand-ink" strokeWidth={1.5} aria-hidden="true" />
        <h2 className="text-sm font-bold text-nt-ink">Mã QR tiếp đón</h2>
      </div>

      <div
        data-testid="appointment-qr-blurred"
        aria-hidden="true"
        className="flex h-[132px] items-center justify-center rounded-nt-control border border-dashed border-nt-rule-strong bg-nt-well"
      >
        <div className="grid grid-cols-9 gap-1 opacity-60 blur-sm">
          {new Array<number>(81).fill(0).map((cell, index) => (
            <span
              key={`${String(cell)}-${String(index)}`}
              className={
                index % 3 === 0 ? 'h-2.5 w-2.5 bg-nt-ink' : 'h-2.5 w-2.5 bg-nt-rule-strong'
              }
            />
          ))}
        </div>
      </div>

      <p className="text-xs text-nt-ink-subtle">Mã QR được ẩn để bảo vệ lịch hẹn của bạn.</p>

      {errorText ? (
        <Alert variant="destructive">
          <AlertDescription>{errorText}</AlertDescription>
        </Alert>
      ) : null}

      {mode === 'idle' ? (
        <div className="space-y-2">
          <Button
            type="button"
            size="lg"
            disabled={isRevealing}
            onClick={handlePrimaryAction}
            className="w-full min-h-[48px] bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
          >
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            {isRevealing ? 'Đang xác minh...' : 'Xác minh để hiện mã'}
          </Button>
          {hasCustomerEmail ? (
            <Button
              type="button"
              variant="ghost"
              size="default"
              disabled={isRevealing}
              onClick={() => {
                setMode('phone');
                setErrorText(null);
              }}
              className="w-full min-h-[44px] text-nt-tenant-brand-ink"
            >
              Xác minh bằng mã lịch hẹn và số điện thoại
            </Button>
          ) : null}
        </div>
      ) : null}

      {mode === 'otp' ? (
        <div className="space-y-2">
          <EmailOtpSheet
            open
            tenantCode={tenantSlug}
            purpose="qr_reveal"
            presentation="inline"
            onSendOtp={onSendOtp}
            onVerifyOtp={onVerifyOtp}
            onVerified={() => reveal(undefined, true)}
            onClose={() => {
              setMode('idle');
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="default"
            onClick={() => {
              setMode('phone');
              setErrorText(null);
            }}
            className="w-full min-h-[44px] text-nt-tenant-brand-ink"
          >
            Xác minh bằng mã lịch hẹn và số điện thoại
          </Button>
        </div>
      ) : null}

      {mode === 'phone' ? (
        <div className="space-y-2">
          <AppointmentPhoneVerificationForm
            appointmentCode={appointmentCode}
            presentation={presentation}
            submitLabel="Xác minh để hiện mã"
            onSubmit={(customerPhone) => reveal(customerPhone)}
          />
          {hasCustomerEmail ? (
            <Button
              type="button"
              variant="ghost"
              size="default"
              onClick={() => {
                setMode('otp');
                setErrorText(null);
              }}
              className="w-full min-h-[44px] text-nt-tenant-brand-ink"
            >
              Xác minh bằng email
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
