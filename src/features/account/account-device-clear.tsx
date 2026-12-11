'use client';

import { Trash2 } from 'lucide-react';
import { useId } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

export interface AccountDeviceClearProps {
  isClearing: boolean;
  message: string | null;
  errorMessage: string | null;
  onClear: () => Promise<void>;
}

/**
 * `Xóa thiết bị này` control. It removes the Customer session cookies and the
 * `nt.ledger.v1` store while leaving Tenant Staff OIDC cookies untouched, and
 * states plainly that Appointments are not cancelled.
 */
export function AccountDeviceClear({
  isClearing,
  message,
  errorMessage,
  onClear,
}: AccountDeviceClearProps) {
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-5"
    >
      <div className="space-y-1">
        <h2 id={headingId} className="text-base font-bold text-nt-ink">
          Thiết bị này
        </h2>
        <p className="text-sm text-nt-ink-muted">
          Xóa phiên đăng nhập khách hàng và danh sách lịch hẹn đã lưu trên thiết bị này. Phiên đăng
          nhập của nhân viên cơ sở không bị ảnh hưởng.
        </p>
        <p className="text-sm font-semibold text-nt-ink">
          Lịch hẹn của bạn vẫn hoạt động và không bị hủy.
        </p>
      </div>

      <Button
        type="button"
        variant="secondary"
        size="default"
        disabled={isClearing}
        onClick={() => {
          void onClear();
        }}
        className="min-h-[44px] w-full"
      >
        <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        {isClearing ? 'Đang xóa...' : 'Xóa thiết bị này'}
      </Button>

      {message ? (
        <p role="status" className="text-sm text-nt-moss-ink">
          {message}
        </p>
      ) : null}

      {errorMessage ? (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}
    </section>
  );
}
