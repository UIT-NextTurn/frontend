'use client';

import { AlertTriangle, Camera, PauseCircle, QrCode, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { CheckInTerminalRecoveryKind } from '@/features/check-in/check-in.types';

export interface CheckInRecoveryViewProps {
  tenantSlug: string;
  tenantName: string;
  kind: CheckInTerminalRecoveryKind;
  hasSavedDraft?: boolean;
  onRetry?: () => void;
}

/**
 * Dedicated recovery views for Reception Point QR resolution and dynamic expiry
 * (ISS-010 §C2–§C3, §C10). Never displays raw backend error codes, never mounts
 * an in-page camera scanner, never displays a synthetic countdown timer, and
 * never auto-retries.
 */
export function CheckInRecoveryView({
  tenantSlug,
  tenantName,
  kind,
  hasSavedDraft = false,
  onRetry,
}: CheckInRecoveryViewProps) {
  const router = useRouter();

  const handleGoBack = () => {
    if (typeof window !== 'undefined' && window.history.length > 1) {
      window.history.back();
      return;
    }
    router.push(`/${encodeURIComponent(tenantSlug)}`);
  };

  if (kind === 'expired_qr') {
    return (
      <section
        role="alert"
        data-checkin-recovery="expired_qr"
        className="space-y-5 rounded-nt-ticket border border-nt-amber-border bg-nt-customer-card p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-nt-control bg-nt-amber-wash text-nt-amber-ink">
            <Camera className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold leading-snug text-nt-ink">Mã QR đã hết hạn</h1>
            <p className="text-sm leading-relaxed text-nt-ink-muted">
              Mã QR tại điểm tiếp đón tự động đổi mới mỗi 60 giây nên mã bạn vừa quét không còn hiệu
              lực.
            </p>
          </div>
        </div>

        <ol className="space-y-2.5 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm text-nt-ink">
          <li className="flex gap-2.5">
            <span className="font-tabular font-bold text-nt-brand">1.</span>
            <span>Mở ứng dụng camera trên điện thoại của bạn.</span>
          </li>
          <li className="flex gap-2.5">
            <span className="font-tabular font-bold text-nt-brand">2.</span>
            <span>Quét lại mã QR mới nhất đang hiển thị tại quầy tiếp đón.</span>
          </li>
          <li className="flex gap-2.5">
            <span className="font-tabular font-bold text-nt-brand">3.</span>
            <span>
              Quay lại trang này — các thông tin bạn đã nhập trên thiết bị này sẽ được khôi phục tự
              động.
            </span>
          </li>
        </ol>

        {hasSavedDraft ? (
          <p className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-3.5 py-2.5 text-xs font-medium text-nt-brand">
            Thông tin biểu mẫu của bạn đã được lưu tạm cho điểm tiếp đón này và sẽ tự động điền lại
            sau khi quét mã mới.
          </p>
        ) : null}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={handleGoBack}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90"
          >
            Quay lại
          </button>
          <p className="rounded-nt-control border border-nt-rule bg-nt-well px-3.5 py-2.5 text-center text-xs font-medium text-nt-ink-muted">
            Cần hỗ trợ ngay? Hỏi nhân viên quầy tại {tenantName}.
          </p>
        </div>
      </section>
    );
  }

  if (kind === 'inactive_point') {
    return (
      <section
        role="alert"
        data-checkin-recovery="inactive_point"
        className="space-y-5 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-nt-control bg-nt-well text-nt-ink-muted">
            <PauseCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold leading-snug text-nt-ink">
              Điểm tiếp đón đang tạm ngưng
            </h1>
            <p className="text-sm leading-relaxed text-nt-ink-muted">
              Điểm tiếp đón này hiện chưa nhận lượt check-in. Vui lòng thử lại sau khi nhân viên mở
              lại quầy hoặc di chuyển sang điểm tiếp đón khác.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Thử lại</span>
            </button>
          ) : null}
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/tickets/recover`}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
          >
            Xem phiếu của bạn
          </Link>
        </div>
      </section>
    );
  }

  if (kind === 'missing_token') {
    return (
      <section
        data-checkin-recovery="missing_token"
        className="space-y-5 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-6"
      >
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-nt-control bg-nt-brand-wash text-nt-brand">
            <QrCode className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-bold leading-snug text-nt-ink">
              Quét mã QR tại điểm tiếp đón
            </h1>
            <p className="text-sm leading-relaxed text-nt-ink-muted">
              Để làm thủ tục check-in hoặc lấy số vãng lai tại {tenantName}, vui lòng mở camera điện
              thoại và quét mã QR hiển thị trực tiếp tại quầy tiếp đón.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/book`}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
          >
            Đặt lịch hẹn trước
          </Link>
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/tickets/recover`}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
          >
            Phiếu của bạn
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section
      role="alert"
      data-checkin-recovery={kind}
      className="space-y-5 rounded-nt-ticket border border-nt-crimson-border bg-nt-customer-card p-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-nt-control bg-nt-crimson-wash text-nt-crimson-ink">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h1 className="text-xl font-bold leading-snug text-nt-ink">
            {kind === 'network_error' ? 'Không thể xác thực mã QR' : 'Mã QR không hợp lệ'}
          </h1>
          <p className="text-sm leading-relaxed text-nt-ink-muted">
            {kind === 'network_error'
              ? 'Kết nối đang gián đoạn. Vui lòng kiểm tra mạng và thử lại.'
              : 'Mã QR này không thuộc điểm tiếp đón hợp lệ tại cơ sở. Vui lòng quét lại mã QR tại quầy tiếp đón.'}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        {kind === 'network_error' && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        ) : (
          <Link
            href={`/${encodeURIComponent(tenantSlug)}`}
            className="inline-flex min-h-12 w-full items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
          >
            Về trang cơ sở
          </Link>
        )}
      </div>
    </section>
  );
}
