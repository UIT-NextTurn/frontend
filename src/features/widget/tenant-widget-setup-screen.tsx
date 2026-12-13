'use client';

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Globe,
  Info,
  KeyRound,
  Lock,
} from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { Button } from '@/components/ui/button';
import type { TenantWidgetSetupData } from '@/lib/widget/widget-setup';

export interface TenantWidgetSetupScreenProps {
  setup: TenantWidgetSetupData;
}

type CopyTarget = 'apiKey' | 'iframeSnippet';

interface CopyFeedbackState {
  target: CopyTarget | null;
  status: 'idle' | 'copied' | 'error';
  message: string;
}

async function copyTextWithFallback(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to execCommand fallback for non-secure contexts.
    }
  }

  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false;
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();

  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

/**
 * Read-only Operational view for `Tenant Administrator` at `/<tenantSlug>/tenant/widget`.
 * Displays non-secret integration status, public Widget Key, masked secret chip,
 * allowed iframe origins, copyable `<iframe>` markup, and Platform Owner support guidance.
 */
export function TenantWidgetSetupScreen({ setup }: TenantWidgetSetupScreenProps) {
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState>({
    target: null,
    status: 'idle',
    message: '',
  });

  async function handleCopy(target: CopyTarget, value: string, successMessage: string) {
    const copied = await copyTextWithFallback(value);
    if (copied) {
      setCopyFeedback({
        target,
        status: 'copied',
        message: successMessage,
      });
      return;
    }

    setCopyFeedback({
      target,
      status: 'error',
      message: 'Không thể sao chép tự động. Vui lòng chọn và sao chép thủ công.',
    });
  }

  return (
    <section aria-labelledby="widget-setup-heading" className="space-y-6">
      <header className="space-y-1.5">
        <h1
          id="widget-setup-heading"
          className="text-2xl font-bold leading-[1.28] tracking-tight text-nt-ink"
        >
          Tích hợp Widget đặt lịch
        </h1>
        <p className="text-sm leading-[1.55] text-nt-ink-muted">
          Xem cấu hình nhúng lịch hẹn trực tuyến cho trang web của cơ sở{' '}
          <span className="font-mono font-medium text-nt-ink">{setup.tenantSlug}</span>.
        </p>
      </header>

      <Alert variant={setup.configured ? 'success' : 'warning'}>
        {setup.configured ? (
          <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        )}
        <AlertTitle>
          {setup.configured ? 'Đã kích hoạt bởi hỗ trợ nền tảng' : 'Chưa cấu hình tích hợp nhúng'}
        </AlertTitle>
        <AlertDescription>
          {setup.configured
            ? 'Tiện ích đặt lịch đã sẵn sàng hoạt động trên các tên miền được cấp phép bên dưới.'
            : 'Cơ sở chưa được thiết lập cấu hình nhúng tiện ích. Vui lòng liên hệ bộ phận hỗ trợ nền tảng để kích hoạt.'}
        </AlertDescription>
      </Alert>

      <div
        role="status"
        aria-live="polite"
        className={copyFeedback.status === 'idle' ? 'sr-only' : 'text-sm font-medium'}
      >
        {copyFeedback.status === 'copied' ? (
          <span className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-moss-border bg-nt-moss-wash px-3 py-1.5 text-nt-moss-ink">
            <Check className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            {copyFeedback.message}
          </span>
        ) : null}
        {copyFeedback.status === 'error' ? (
          <span className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash px-3 py-1.5 text-nt-crimson-ink">
            <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            {copyFeedback.message}
          </span>
        ) : null}
      </div>

      <ArchitecturalPane>
        <ArchitecturalPaneHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
            <ArchitecturalPaneTitle>Thông tin định danh tích hợp</ArchitecturalPaneTitle>
          </div>
          <ArchitecturalPaneDescription>
            Mã định danh công khai dùng trong bước kết nối từ trang chủ doanh nghiệp; khóa bí mật
            chỉ được lưu và đối chiếu ở phía máy chủ.
          </ArchitecturalPaneDescription>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent>
          <dl className="divide-y divide-nt-rule">
            <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <dt className="text-xs font-semibold leading-[1.45] text-nt-ink-muted">
                  Mã tích hợp Widget
                </dt>
                <dd className="mt-1.5">
                  {setup.widgetApiKey ? (
                    <code className="inline-block rounded-nt-instrument border border-nt-rule bg-nt-well px-3 py-1.5 font-mono text-sm font-medium text-nt-ink">
                      {setup.widgetApiKey}
                    </code>
                  ) : (
                    <span className="inline-flex items-center rounded-nt-control border border-nt-rule bg-nt-well px-2.5 py-1 text-xs font-medium text-nt-ink-muted">
                      Chưa cấp phát
                    </span>
                  )}
                </dd>
              </div>
              {setup.widgetApiKey ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void handleCopy('apiKey', setup.widgetApiKey ?? '', 'Đã sao chép mã tích hợp.')
                  }
                >
                  {copyFeedback.target === 'apiKey' && copyFeedback.status === 'copied' ? (
                    <Check className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  Sao chép mã
                </Button>
              ) : null}
            </div>

            <div className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <dt className="text-xs font-semibold leading-[1.45] text-nt-ink-muted">
                  Khóa bí mật Widget
                </dt>
                <dd className="mt-1.5">
                  {setup.hasSecret ? (
                    <span className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2.5 py-1 text-xs font-semibold text-nt-brand">
                      <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      Đã cấp phát - lưu trữ bảo mật phía máy chủ
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-nt-control border border-nt-rule bg-nt-well px-2.5 py-1 text-xs font-medium text-nt-ink-muted">
                      Chưa cấp phát
                    </span>
                  )}
                </dd>
              </div>
            </div>
          </dl>
        </ArchitecturalPaneContent>
      </ArchitecturalPane>

      <ArchitecturalPane>
        <ArchitecturalPaneHeader>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
            <ArchitecturalPaneTitle>Tên miền được phép nhúng</ArchitecturalPaneTitle>
          </div>
          <ArchitecturalPaneDescription>
            Danh sách chỉ đọc các địa chỉ gốc hợp lệ được phép nhúng tiện ích đặt lịch của cơ sở.
          </ArchitecturalPaneDescription>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent className="p-0">
          {setup.allowedOrigins.length > 0 ? (
            <div className="overflow-x-auto">
              <table
                aria-label="Tên miền được phép nhúng"
                className="w-full border-collapse text-left text-sm"
              >
                <thead className="border-b border-nt-rule bg-nt-well text-xs font-semibold text-nt-ink-muted">
                  <tr>
                    <th scope="col" className="px-5 py-3">
                      Địa chỉ gốc (Origin)
                    </th>
                    <th scope="col" className="px-5 py-3">
                      Trạng thái
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nt-rule">
                  {setup.allowedOrigins.map((origin) => (
                    <tr key={origin} className="bg-nt-surface">
                      <td className="px-5 py-3 font-mono text-xs font-medium text-nt-ink">
                        {origin}
                      </td>
                      <td className="px-5 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-0.5 text-xs font-semibold text-nt-brand">
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            strokeWidth={1.5}
                            aria-hidden="true"
                          />
                          Được phép nhúng
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-5 py-4 text-sm text-nt-ink-muted">
              Chưa có tên miền nào được cấp phép nhúng.
            </p>
          )}
        </ArchitecturalPaneContent>
      </ArchitecturalPane>

      <ArchitecturalPane>
        <ArchitecturalPaneHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Code2 className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
                <ArchitecturalPaneTitle>Mã nhúng trang web</ArchitecturalPaneTitle>
              </div>
              <ArchitecturalPaneDescription>
                Dán đoạn mã khung nhúng sau vào trang đặt lịch trên website doanh nghiệp.
              </ArchitecturalPaneDescription>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                void handleCopy('iframeSnippet', setup.iframeSnippet, 'Đã sao chép mã nhúng.')
              }
            >
              {copyFeedback.target === 'iframeSnippet' && copyFeedback.status === 'copied' ? (
                <Check className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
              Sao chép mã nhúng
            </Button>
          </div>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent className="space-y-3">
          <pre
            data-testid="widget-iframe-snippet"
            className="overflow-x-auto rounded-nt-instrument border border-nt-rule bg-nt-well p-4 font-mono text-xs leading-relaxed text-nt-ink"
          >
            <code>{setup.iframeSnippet}</code>
          </pre>
          <p className="text-xs leading-[1.45] text-nt-ink-muted">
            Giữ nguyên tiêu đề khung nhúng và không thêm quyền điều hướng trang chính hoặc thông tin
            xác thực vào đường dẫn.
          </p>
        </ArchitecturalPaneContent>
      </ArchitecturalPane>

      <Alert variant="info" role="note">
        <Info className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        <AlertTitle>Cần cập nhật tên miền hoặc xoay khóa bí mật?</AlertTitle>
        <AlertDescription>
          Việc thêm, gỡ tên miền được phép nhúng hoặc xoay khóa bí mật hiện do Quản trị viên nền
          tảng thực hiện trực tiếp. Vui lòng gửi yêu cầu qua kênh hỗ trợ chính thức kèm mã cơ sở{' '}
          <span className="font-mono font-semibold">{setup.tenantSlug}</span>.
        </AlertDescription>
      </Alert>
    </section>
  );
}
