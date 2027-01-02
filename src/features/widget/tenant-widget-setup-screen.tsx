'use client';

import {
  TriangleExclamationPoint,
  Check,
  CircleCheck,
  CodeXml,
  Copy,
  Globe,
  Info,
  KeyRound,
  Lock,
  ShieldCheck,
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
import { type CopyFeedbackStatus, copyTextWithFallback } from '@/lib/clipboard';
import type { TenantWidgetSetupData } from '@/lib/widget/widget-setup';

export interface TenantWidgetSetupScreenProps {
  setup: TenantWidgetSetupData;
}

type CopyTarget = 'apiKey' | 'iframeSnippet';

interface CopyFeedbackState {
  target: CopyTarget | null;
  status: CopyFeedbackStatus;
  message: string;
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
          <CircleCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <TriangleExclamationPoint className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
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
            <TriangleExclamationPoint className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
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
                          <CircleCheck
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
                <CodeXml className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
                <ArchitecturalPaneTitle>Mã nhúng trang web</ArchitecturalPaneTitle>
              </div>
              <ArchitecturalPaneDescription>
                Dán đoạn mã khung nhúng sau vào trang đặt lịch trên website doanh nghiệp.
              </ArchitecturalPaneDescription>
            </div>
            {setup.configured ? (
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
            ) : null}
          </div>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent className="space-y-3">
          {setup.configured ? (
            <>
              <pre
                data-testid="widget-iframe-snippet"
                className="overflow-x-auto rounded-nt-instrument border border-nt-rule bg-nt-well p-4 font-mono text-xs leading-relaxed text-nt-ink"
              >
                <code>{setup.iframeSnippet}</code>
              </pre>
              <p className="text-xs leading-[1.45] text-nt-ink-muted">
                Giữ nguyên tiêu đề khung nhúng và không thêm quyền điều hướng trang chính hoặc thông
                tin xác thực vào đường dẫn.
              </p>
            </>
          ) : (
            <p className="text-sm text-nt-ink-muted">
              Chưa có mã nhúng khả dụng. Vui lòng liên hệ bộ phận hỗ trợ nền tảng để kích hoạt tích
              hợp tiện ích.
            </p>
          )}
        </ArchitecturalPaneContent>
      </ArchitecturalPane>

      <ArchitecturalPane data-testid="widget-sso-docs">
        <ArchitecturalPaneHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
            <ArchitecturalPaneTitle>Tài liệu kết nối SSO cho trang chủ</ArchitecturalPaneTitle>
          </div>
          <ArchitecturalPaneDescription>
            Bắt tay <code className="font-mono text-xs">nextturn.widget.v1</code> qua{' '}
            <code className="font-mono text-xs">postMessage</code> và ký 8 trường định danh bằng
            HMAC-SHA256 để truyền phiên của khách hàng vào Widget.
          </ArchitecturalPaneDescription>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent className="space-y-5 text-sm leading-[1.55]">
          <section className="space-y-2" aria-labelledby="widget-sso-handshake-heading">
            <h3 id="widget-sso-handshake-heading" className="text-sm font-semibold text-nt-ink">
              Quy trình bắt tay postMessage
            </h3>
            <ol className="list-decimal space-y-2 pl-5 text-nt-ink-muted">
              <li>
                Khi trang chủ tải khung nhúng trỏ tới{' '}
                <code className="font-mono text-xs text-nt-ink">/{setup.tenantSlug}/widget</code>,
                Widget gửi <code className="font-mono text-xs">NEXTTURN_WIDGET_READY</code> qua{' '}
                <code className="font-mono text-xs">postMessage</code> tới từng Allowed Origin đã
                đăng ký (hoặc chính xác origin của trang chủ) kèm{' '}
                <code className="font-mono text-xs">tenantSlug</code>,{' '}
                <code className="font-mono text-xs">handshakeId</code> và{' '}
                <code className="font-mono text-xs">ts</code>. Tin nhắn này được gửi lặp lại một lần
                sau 2500 ms nếu trang chủ chưa phản hồi.
              </li>
              <li>
                Trang chủ lắng nghe sự kiện <code className="font-mono text-xs">message</code>, kiểm
                tra <code className="font-mono text-xs">event.origin</code> thuộc Allowed Origin và{' '}
                <code className="font-mono text-xs">handshakeId</code> khớp, rồi gửi{' '}
                <code className="font-mono text-xs">NEXTTURN_WIDGET_SSO_INIT</code> về origin của
                Widget với{' '}
                <code className="font-mono text-xs">{`{ protocol: 'nextturn.widget.v1', type: 'NEXTTURN_WIDGET_SSO_INIT', handshakeId, payload }`}</code>
                .
              </li>
              <li>
                Widget gọi máy chủ xác minh chữ ký rồi trả{' '}
                <code className="font-mono text-xs">NEXTTURN_WIDGET_AUTH_RESULT</code> gồm{' '}
                <code className="font-mono text-xs">handshakeId</code>,{' '}
                <code className="font-mono text-xs">ok</code>,{' '}
                <code className="font-mono text-xs">sessionMode</code>,{' '}
                <code className="font-mono text-xs">errorCode</code> và{' '}
                <code className="font-mono text-xs">retryable</code>.
              </li>
              <li>
                Trang chủ gửi <code className="font-mono text-xs">NEXTTURN_WIDGET_LOGOUT</code> khi
                khách hàng đăng xuất. Widget cũng gửi{' '}
                <code className="font-mono text-xs">NEXTTURN_WIDGET_REAUTH_REQUIRED</code>,{' '}
                <code className="font-mono text-xs">NEXTTURN_WIDGET_BOOKING_COMPLETED</code> và{' '}
                <code className="font-mono text-xs">NEXTTURN_WIDGET_RESIZE</code> cho trang chủ.
              </li>
              <li>
                Nếu trang chủ không phản hồi, khách hàng vẫn xem được danh sách dịch vụ và xác thực
                bằng Email OTP ngay trong Widget.
              </li>
            </ol>
          </section>

          <section className="space-y-2" aria-labelledby="widget-sso-hmac-heading">
            <h3 id="widget-sso-hmac-heading" className="text-sm font-semibold text-nt-ink">
              Dữ liệu định danh và chữ ký HMAC-SHA256
            </h3>
            <p className="text-nt-ink-muted">
              Chuỗi 8 trường theo đúng thứ tự sau, nối bằng dấu{' '}
              <code className="font-mono text-xs text-nt-ink">|</code>:
            </p>
            <pre
              data-testid="widget-sso-canonical-string"
              className="overflow-x-auto rounded-nt-instrument border border-nt-rule bg-nt-well p-4 font-mono text-xs leading-relaxed text-nt-ink"
            >
              <code>
                widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp|originDomain|nonce
              </code>
            </pre>
            <p className="text-nt-ink-muted">
              Dùng Khóa bí mật Widget ở máy chủ doanh nghiệp để tạo chữ ký HMAC-SHA256 từ chuỗi trên
              và gửi trong trường <code className="font-mono text-xs">signature</code> (dạng hex 64
              ký tự hoặc Base64).
            </p>
            <ul className="list-disc space-y-2 pl-5 text-nt-ink-muted">
              <li>
                <code className="font-mono text-xs">widgetApiKey</code>: Mã tích hợp Widget công
                khai của cơ sở.
              </li>
              <li>
                <code className="font-mono text-xs">externalMemberId</code> và{' '}
                <code className="font-mono text-xs">fullName</code>: mã thành viên và họ tên khách
                hàng do trang chủ doanh nghiệp gửi lên.
              </li>
              <li>
                <code className="font-mono text-xs">email</code> và{' '}
                <code className="font-mono text-xs">phoneNumber</code>: thông tin liên hệ của khách
                hàng; cần có ít nhất một trường.
              </li>
              <li>
                <code className="font-mono text-xs">timestamp</code>: mốc thời gian dạng giây epoch,
                lệch tối đa 300 giây so với máy chủ.
              </li>
              <li>
                <code className="font-mono text-xs">originDomain</code>: đúng Allowed Origin của
                trang chủ và khớp <code className="font-mono text-xs">event.origin</code>.
              </li>
              <li>
                <code className="font-mono text-xs">nonce</code>: chuỗi ngẫu nhiên 16 đến 128 ký tự
                URL-safe, chỉ dùng một lần cho mỗi yêu cầu.
              </li>
            </ul>
          </section>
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
