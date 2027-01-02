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
  RefreshCw,
  ShieldCheck,
  Trash,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import {
  addWidgetAllowedDomainSchema,
  parseRotateWidgetSecretPayload,
  tenantWidgetConfigSchema,
  type RotatedWidgetSecret,
  type TenantWidgetConfig,
  type WidgetAllowedDomain,
} from '@/features/widget/widget-management.schema';
import { type CopyFeedbackStatus, copyTextWithFallback } from '@/lib/clipboard';
import type { TenantWidgetSetupData } from '@/lib/widget/widget-setup';

export interface TenantWidgetSetupScreenProps {
  setup: TenantWidgetSetupData;
}

type CopyTarget = 'apiKey' | 'iframeSnippet' | 'secret';

interface CopyFeedbackState {
  target: CopyTarget | null;
  status: CopyFeedbackStatus;
  message: string;
}

interface WidgetConfigState {
  configured: boolean;
  widgetApiKey: string | null;
  allowedOrigins: string[];
  hasSecret: boolean;
  domains: WidgetAllowedDomain[];
}

function toConfigState(setup: TenantWidgetSetupData): WidgetConfigState {
  return {
    configured: setup.configured,
    widgetApiKey: setup.widgetApiKey,
    allowedOrigins: setup.allowedOrigins,
    hasSecret: setup.hasSecret,
    domains: setup.domains ?? [],
  };
}

async function readWidgetConfigResponse(
  response: Response,
  fallbackMessage: string
): Promise<TenantWidgetConfig> {
  const payload = await parseTenantAdminResponse<unknown>(response, fallbackMessage);
  const parsed = tenantWidgetConfigSchema.safeParse(payload);
  if (!parsed.success) {
    throw new TenantAdminApiError('Phản hồi cấu hình Widget không hợp lệ.', 502);
  }
  return parsed.data;
}

function resolveActionErrorMessage(error: unknown, fallback: string): string {
  return error instanceof TenantAdminApiError ? error.message : fallback;
}

/**
 * Operational view for `Tenant Administrator` at `/<tenantSlug>/tenant/widget`.
 * Displays DB-backed integration status, public Widget Key, masked secret chip,
 * Allowed Origin add/remove controls, one-time Widget Secret Key rotation,
 * copyable `<iframe>` markup, and Platform Owner support guidance.
 * Keying by `tenantSlug` clears any rotated secret state on navigation to another Tenant.
 */
export function TenantWidgetSetupScreen({ setup }: TenantWidgetSetupScreenProps) {
  return <TenantWidgetSetupContent key={setup.tenantSlug} setup={setup} />;
}

function TenantWidgetSetupContent({ setup }: TenantWidgetSetupScreenProps) {
  const [config, setConfig] = useState<WidgetConfigState>(() => toConfigState(setup));
  const [originInput, setOriginInput] = useState('');
  const [originError, setOriginError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [removingDomainId, setRemovingDomainId] = useState<string | null>(null);
  const [isRotating, setIsRotating] = useState(false);
  const [rotatedSecret, setRotatedSecret] = useState<RotatedWidgetSecret | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState>({
    target: null,
    status: 'idle',
    message: '',
  });

  const domainRows = useMemo(
    () =>
      config.domains.length > 0
        ? config.domains.map((domain) => ({
            key: domain.id,
            id: domain.id as string | null,
            origin: domain.normalizedOrigin ?? domain.domainName,
          }))
        : config.allowedOrigins.map((origin) => ({
            key: origin,
            id: null,
            origin,
          })),
    [config.domains, config.allowedOrigins]
  );

  function applyConfigData(data: TenantWidgetConfig) {
    setConfig({
      configured: data.configured,
      widgetApiKey: data.widgetApiKey ?? null,
      allowedOrigins: data.allowedOrigins,
      hasSecret: data.hasSecret,
      domains: data.domains,
    });
  }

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

  async function handleAddOrigin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOriginError(null);
    setActionError(null);
    setActionMessage(null);

    const parsed = addWidgetAllowedDomainSchema.safeParse({ domainName: originInput });
    if (!parsed.success) {
      setOriginError(parsed.error.issues[0]?.message ?? 'Địa chỉ gốc (origin) không hợp lệ.');
      return;
    }

    setIsAdding(true);
    try {
      const response = await fetch('/api/tenant/widget/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainName: parsed.data.domainName }),
      });
      const data = await readWidgetConfigResponse(
        response,
        'Không thể thêm tên miền được phép nhúng. Vui lòng thử lại.'
      );
      applyConfigData(data);
      setOriginInput('');
      setActionMessage('Đã thêm tên miền được phép nhúng.');
    } catch (error) {
      const fieldMessage =
        error instanceof TenantAdminApiError ? error.fieldErrors?.domainName : undefined;
      if (fieldMessage) {
        setOriginError(fieldMessage);
      } else {
        setActionError(
          resolveActionErrorMessage(
            error,
            'Không thể thêm tên miền được phép nhúng. Vui lòng thử lại.'
          )
        );
      }
    } finally {
      setIsAdding(false);
    }
  }

  async function handleRemoveOrigin(domain: WidgetAllowedDomain) {
    const domainId = domain.id.trim();
    if (!domainId) {
      return;
    }

    const origin = domain.normalizedOrigin ?? domain.domainName;
    setActionError(null);
    setActionMessage(null);
    setRemovingDomainId(domainId);
    try {
      const response = await fetch(`/api/tenant/widget/domains/${encodeURIComponent(domainId)}`, {
        method: 'DELETE',
      });
      const data = await readWidgetConfigResponse(
        response,
        'Không thể gỡ tên miền được phép nhúng. Vui lòng thử lại.'
      );
      applyConfigData(data);
      setActionMessage(`Đã gỡ tên miền ${origin}.`);
    } catch (error) {
      setActionError(
        resolveActionErrorMessage(error, 'Không thể gỡ tên miền được phép nhúng. Vui lòng thử lại.')
      );
    } finally {
      setRemovingDomainId(null);
    }
  }

  async function handleRotateSecret() {
    setActionError(null);
    setActionMessage(null);
    setIsRotating(true);
    try {
      const response = await fetch('/api/tenant/widget/rotate-secret', {
        method: 'POST',
      });
      const payload = await parseTenantAdminResponse<unknown>(
        response,
        'Không thể xoay khóa bí mật Widget lúc này. Vui lòng thử lại sau.'
      );
      const rotated = parseRotateWidgetSecretPayload(payload);
      if (!rotated) {
        throw new TenantAdminApiError('Phản hồi xoay khóa bí mật Widget không hợp lệ.', 502);
      }

      setConfig((previous) => ({
        ...previous,
        configured: Boolean(rotated.widgetApiKey) && previous.allowedOrigins.length > 0,
        widgetApiKey: rotated.widgetApiKey,
        hasSecret: true,
      }));
      setRotatedSecret(rotated);
      setCopyFeedback({ target: null, status: 'idle', message: '' });
    } catch (error) {
      setActionError(
        resolveActionErrorMessage(
          error,
          'Không thể xoay khóa bí mật Widget lúc này. Vui lòng thử lại sau.'
        )
      );
    } finally {
      setIsRotating(false);
    }
  }

  function handleDismissRotatedSecret() {
    setRotatedSecret(null);
    setCopyFeedback((previous) =>
      previous.target === 'secret' ? { target: null, status: 'idle', message: '' } : previous
    );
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

      <Alert variant={config.configured ? 'success' : 'warning'}>
        {config.configured ? (
          <CircleCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <TriangleExclamationPoint className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        )}
        <AlertTitle>
          {config.configured ? 'Đã kích hoạt bởi hỗ trợ nền tảng' : 'Chưa cấu hình tích hợp nhúng'}
        </AlertTitle>
        <AlertDescription>
          {config.configured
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

      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle>Không thể cập nhật cấu hình Widget</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}

      {actionMessage ? (
        <p aria-live="polite" className="text-sm font-medium text-nt-moss-ink">
          {actionMessage}
        </p>
      ) : null}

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
                  {config.widgetApiKey ? (
                    <code className="inline-block rounded-nt-instrument border border-nt-rule bg-nt-well px-3 py-1.5 font-mono text-sm font-medium text-nt-ink">
                      {config.widgetApiKey}
                    </code>
                  ) : (
                    <span className="inline-flex items-center rounded-nt-control border border-nt-rule bg-nt-well px-2.5 py-1 text-xs font-medium text-nt-ink-muted">
                      Chưa cấp phát
                    </span>
                  )}
                </dd>
              </div>
              {config.widgetApiKey ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void handleCopy('apiKey', config.widgetApiKey ?? '', 'Đã sao chép mã tích hợp.')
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

            <div className="flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <dt className="text-xs font-semibold leading-[1.45] text-nt-ink-muted">
                  Khóa bí mật Widget
                </dt>
                <dd className="mt-1.5">
                  {config.hasSecret ? (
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
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isRotating}
                onClick={() => void handleRotateSecret()}
              >
                <RefreshCw
                  className={
                    isRotating ? 'h-4 w-4 animate-spin motion-reduce:animate-none' : 'h-4 w-4'
                  }
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                {isRotating ? 'Đang xoay khóa…' : 'Xoay khóa bí mật Widget'}
              </Button>
            </div>
          </dl>

          {rotatedSecret ? (
            <div
              data-testid="widget-rotated-secret-panel"
              role="region"
              aria-label="Khóa bí mật Widget mới"
              className="mt-4 space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
            >
              <div className="flex items-start gap-2">
                <TriangleExclamationPoint
                  className="mt-0.5 h-4 w-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="font-semibold">Khóa bí mật Widget mới chỉ hiển thị một lần</p>
                  <p className="text-xs leading-relaxed">
                    Sao chép và lưu khóa này ở máy chủ doanh nghiệp trước khi đóng. Khóa sẽ bị xóa
                    khỏi màn hình khi đóng hoặc rời trang.
                  </p>
                </div>
              </div>
              <code
                data-testid="widget-rotated-secret"
                className="block overflow-x-auto rounded-nt-instrument border border-nt-rule bg-nt-surface p-3 font-mono text-xs font-medium text-nt-ink"
              >
                {rotatedSecret.secretKey}
              </code>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    void handleCopy('secret', rotatedSecret.secretKey, 'Đã sao chép khóa bí mật.')
                  }
                >
                  {copyFeedback.target === 'secret' && copyFeedback.status === 'copied' ? (
                    <Check className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  Sao chép khóa bí mật
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleDismissRotatedSecret}
                >
                  Đóng và ẩn khóa bí mật
                </Button>
              </div>
            </div>
          ) : null}
        </ArchitecturalPaneContent>
      </ArchitecturalPane>

      <ArchitecturalPane>
        <ArchitecturalPaneHeader>
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-nt-brand" strokeWidth={1.5} aria-hidden="true" />
            <ArchitecturalPaneTitle>Tên miền được phép nhúng</ArchitecturalPaneTitle>
          </div>
          <ArchitecturalPaneDescription>
            Quản lý các địa chỉ gốc đầy đủ được phép nhúng tiện ích đặt lịch của cơ sở, ví dụ
            https://clinic.vn.
          </ArchitecturalPaneDescription>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent className="p-0">
          <form
            className="space-y-2 border-b border-nt-rule px-5 py-4"
            noValidate
            onSubmit={(event) => void handleAddOrigin(event)}
          >
            <label
              htmlFor="widget-allowed-origin"
              className="block text-sm font-semibold text-nt-ink"
            >
              Địa chỉ gốc (Origin)
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="widget-allowed-origin"
                name="domainName"
                value={originInput}
                onChange={(event) => {
                  setOriginInput(event.target.value);
                  if (originError) {
                    setOriginError(null);
                  }
                }}
                placeholder="https://clinic.vn"
                aria-invalid={originError ? 'true' : undefined}
                aria-describedby={originError ? 'widget-allowed-origin-error' : undefined}
              />
              <Button type="submit" disabled={isAdding}>
                {isAdding ? 'Đang thêm…' : 'Thêm tên miền'}
              </Button>
            </div>
            {originError ? (
              <p
                id="widget-allowed-origin-error"
                role="alert"
                className="text-xs font-medium text-nt-crimson-ink"
              >
                {originError}
              </p>
            ) : null}
            <p className="text-xs leading-[1.45] text-nt-ink-muted">
              Nhập đầy đủ giao thức và tên miền, ví dụ https://clinic.vn hoặc http://localhost:3000.
              Không nhập đường dẫn hoặc ký tự đại diện.
            </p>
          </form>

          {domainRows.length > 0 ? (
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
                    <th scope="col" className="px-5 py-3 text-right">
                      Thao tác
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nt-rule">
                  {domainRows.map((row) => (
                    <tr key={row.key} className="bg-nt-surface">
                      <td className="px-5 py-3 font-mono text-xs font-medium text-nt-ink">
                        {row.origin}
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
                      <td className="px-5 py-3 text-right">
                        <Button
                          type="button"
                          variant="danger-wash"
                          size="sm"
                          aria-label={`Gỡ tên miền ${row.origin}`}
                          disabled={row.id === null || removingDomainId === row.id}
                          onClick={() => {
                            if (row.id === null) {
                              return;
                            }
                            void handleRemoveOrigin({
                              id: row.id,
                              domainName: row.origin,
                              normalizedOrigin: row.origin,
                            });
                          }}
                        >
                          <Trash className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                          {removingDomainId === row.id ? 'Đang gỡ…' : 'Gỡ'}
                        </Button>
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
            {config.configured ? (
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
          {config.configured ? (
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
                Trang chủ lắng nghe sự kiện <code className="font-mono text-xs">postMessage</code>,
                kiểm tra <code className="font-mono text-xs">event.origin</code> thuộc Allowed
                Origin và <code className="font-mono text-xs">handshakeId</code> khớp, rồi gửi{' '}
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
          Bạn có thể tự thêm hoặc gỡ tên miền được phép nhúng và xoay khóa bí mật tại đây. Thay đổi
          được lưu vào cơ sở dữ liệu và có thể mất tối đa 20 giây để áp dụng do bộ nhớ đệm cấu hình
          ngắn hạn. Quản trị viên nền tảng vẫn có thể hỗ trợ qua kênh chính thức kèm mã cơ sở{' '}
          <span className="font-mono font-semibold">{setup.tenantSlug}</span>.
        </AlertDescription>
      </Alert>
    </section>
  );
}
