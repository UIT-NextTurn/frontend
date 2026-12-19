'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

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
import { Label } from '@/components/ui/label';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import { TenantStatusBadge } from '@/features/tenant-admin/components/tenant-status-badge';
import {
  type ConfigureIdpPayload,
  configureIdpSchema,
  IDP_PROVIDER_LABELS,
  IDP_PROVIDER_TYPES,
  type IdpProviderType,
  type TenantIdpConfig,
} from '@/features/tenant-admin/sso/idp-settings.schema';

interface IdpStatusPayload {
  configured: boolean;
  config: TenantIdpConfig | null;
}

interface BffErrorPayload {
  message?: string;
  data?: Record<string, string>;
}

class IdpApiError extends Error {
  readonly fieldErrors?: Record<string, string>;

  constructor(message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'IdpApiError';
    this.fieldErrors = fieldErrors;
  }
}

async function readIdpResponse(response: Response): Promise<IdpStatusPayload> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const err = (payload ?? {}) as BffErrorPayload;
    throw new IdpApiError(
      err.message ?? 'Không thể xử lý yêu cầu cấu hình đăng nhập doanh nghiệp.',
      err.data
    );
  }

  return (payload as { data: IdpStatusPayload }).data;
}

function inferProviderType(providerId: string | undefined): IdpProviderType {
  const normalized = (providerId ?? '').toLowerCase();
  if (normalized.includes('google')) {
    return 'GOOGLE';
  }
  if (
    normalized.includes('entra') ||
    normalized.includes('microsoft') ||
    normalized.includes('azure')
  ) {
    return 'MICROSOFT_ENTRA';
  }
  if (normalized.includes('saml')) {
    return 'SAML';
  }
  return 'OIDC';
}

export interface IdpSettingsScreenProps {
  tenantSlug: string;
}

/**
 * Enterprise Identity Provider configuration screen at `/<tenantSlug>/tenant/sso`.
 */
export function IdpSettingsScreen({ tenantSlug }: IdpSettingsScreenProps) {
  const queryClient = useQueryClient();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [showEditForm, setShowEditForm] = useState(false);

  const idpQuery = useQuery({
    queryKey: ['tenant-idp', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/idp', { cache: 'no-store' });
      return readIdpResponse(response);
    },
  });

  const form = useForm<ConfigureIdpPayload>({
    resolver: zodResolver(configureIdpSchema) as never,
    defaultValues: {
      providerType: 'GOOGLE',
      displayName: '',
      clientId: '',
      clientSecret: '',
      discoveryUrl: '',
      emailDomain: '',
    },
  });

  const selectedProvider = form.watch('providerType');
  const requiresDiscovery = selectedProvider === 'OIDC' || selectedProvider === 'MICROSOFT_ENTRA';

  const saveMutation = useMutation({
    mutationFn: async (values: ConfigureIdpPayload) => {
      const response = await fetch('/api/tenant/idp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      return readIdpResponse(response);
    },
    onSuccess: async (data) => {
      queryClient.setQueryData(['tenant-idp', tenantSlug], data);
      form.setValue('clientSecret', '');
      setSubmitError(null);
      setSubmitSuccess('Đã lưu cấu hình nhà cung cấp danh tính thành công.');
      setShowEditForm(false);
    },
    onError: (error) => {
      setSubmitSuccess(null);
      if (error instanceof IdpApiError) {
        if (error.fieldErrors) {
          for (const [field, message] of Object.entries(error.fieldErrors)) {
            if (
              field === 'providerType' ||
              field === 'displayName' ||
              field === 'clientId' ||
              field === 'clientSecret' ||
              field === 'discoveryUrl' ||
              field === 'emailDomain'
            ) {
              form.setError(field, { type: 'server', message });
            }
          }
        }
        setSubmitError(error.message);
      } else {
        setSubmitError('Không thể lưu cấu hình nhà cung cấp danh tính. Vui lòng thử lại.');
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/tenant/idp', {
        method: 'DELETE',
      });
      return readIdpResponse(response);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(['tenant-idp', tenantSlug], data);
      setDeleteDialogOpen(false);
      setDeleteError(null);
      setShowEditForm(false);
      setSubmitSuccess('Đã gỡ cấu hình nhà cung cấp danh tính.');
      form.reset({
        providerType: 'GOOGLE',
        displayName: '',
        clientId: '',
        clientSecret: '',
        discoveryUrl: '',
        emailDomain: '',
      });
    },
    onError: (error) => {
      setDeleteError(
        error instanceof IdpApiError
          ? error.message
          : 'Không thể gỡ cấu hình nhà cung cấp danh tính. Vui lòng thử lại.'
      );
    },
  });

  const configured = idpQuery.data?.configured ?? false;
  const config = idpQuery.data?.config ?? null;

  const openEditForExisting = () => {
    if (!config) {
      return;
    }
    setSubmitError(null);
    setSubmitSuccess(null);
    form.reset({
      providerType: inferProviderType(config.providerId),
      displayName: config.displayName,
      clientId: config.clientId,
      clientSecret: '',
      discoveryUrl: '',
      emailDomain: config.emailDomains[0] ?? '',
    });
    setShowEditForm(true);
  };

  return (
    <main data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[920px] space-y-5">
        <header className="border-b border-nt-rule pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-nt-ink">
            Đăng nhập doanh nghiệp
          </h1>
          <p className="mt-1 text-sm text-nt-ink-muted">
            Liên kết nhà cung cấp danh tính của tổ chức để nhân sự đăng nhập bằng tài khoản doanh
            nghiệp.
          </p>
        </header>

        {idpQuery.isLoading && (
          <div className="rounded-nt-pane border border-nt-rule bg-nt-surface p-6 text-sm text-nt-ink-muted">
            Đang tải cấu hình nhà cung cấp danh tính…
          </div>
        )}

        {idpQuery.isError && (
          <Alert variant="destructive">
            <AlertDescription>
              {idpQuery.error instanceof IdpApiError
                ? idpQuery.error.message
                : 'Không thể tải cấu hình nhà cung cấp danh tính. Vui lòng thử lại.'}
            </AlertDescription>
          </Alert>
        )}

        {submitSuccess && (
          <Alert>
            <AlertDescription>{submitSuccess}</AlertDescription>
          </Alert>
        )}

        {!idpQuery.isLoading && !idpQuery.isError && !configured && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-nt-pane border border-nt-brand-border bg-nt-brand-wash/60 p-4 text-sm text-nt-ink"
          >
            <ShieldCheck
              className="mt-0.5 h-5 w-5 shrink-0 text-nt-brand"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold text-nt-brand">Chưa cấu hình nhà cung cấp danh tính</p>
              <p className="text-xs leading-relaxed text-nt-ink-muted">
                Hoàn tất biểu mẫu bên dưới để liên kết Google Workspace, Microsoft Entra ID, OIDC
                hoặc SAML cho tên miền email doanh nghiệp của cơ sở.
              </p>
            </div>
          </div>
        )}

        {configured && config && (
          <ArchitecturalPane>
            <ArchitecturalPaneHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <ArchitecturalPaneTitle>{config.displayName}</ArchitecturalPaneTitle>
                  <ArchitecturalPaneDescription>
                    Nhà cung cấp danh tính đang liên kết với cơ sở.
                  </ArchitecturalPaneDescription>
                </div>
                <TenantStatusBadge status={config.enabled ? 'ACTIVE' : 'INACTIVE'} />
              </div>
            </ArchitecturalPaneHeader>
            <ArchitecturalPaneContent className="space-y-4">
              <dl className="grid gap-3 rounded-nt-control border border-nt-rule bg-nt-paper p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-nt-ink-muted">Loại nhà cung cấp</dt>
                  <dd className="mt-0.5 font-mono text-xs font-semibold text-nt-ink">
                    {config.providerId}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-nt-ink-muted">Mã ứng dụng (Client ID)</dt>
                  <dd className="mt-0.5 break-all font-mono text-xs font-semibold text-nt-ink">
                    {config.clientId}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-nt-ink-muted">Tên miền email áp dụng</dt>
                  <dd className="mt-1 flex flex-wrap gap-1.5">
                    {config.emailDomains.map((domain) => (
                      <span
                        key={domain}
                        className="inline-flex items-center rounded-nt-instrument border border-nt-rule bg-nt-surface px-2 py-0.5 font-mono text-xs text-nt-ink"
                      >
                        {domain}
                      </span>
                    ))}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button type="button" variant="secondary" onClick={openEditForExisting}>
                  Cập nhật cấu hình
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteDialogOpen(true);
                  }}
                >
                  <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>Gỡ nhà cung cấp danh tính</span>
                </Button>
              </div>
            </ArchitecturalPaneContent>
          </ArchitecturalPane>
        )}

        {!idpQuery.isLoading && !idpQuery.isError && (!configured || showEditForm) && (
          <ArchitecturalPane>
            <ArchitecturalPaneHeader>
              <ArchitecturalPaneTitle>
                {configured
                  ? 'Cập nhật nhà cung cấp danh tính'
                  : 'Thiết lập nhà cung cấp danh tính'}
              </ArchitecturalPaneTitle>
              <ArchitecturalPaneDescription>
                Khóa bí mật luôn được bảo mật và không hiển thị lại sau khi lưu.
              </ArchitecturalPaneDescription>
            </ArchitecturalPaneHeader>
            <ArchitecturalPaneContent>
              <form
                className="space-y-4"
                noValidate
                onSubmit={form.handleSubmit((values) => {
                  setSubmitError(null);
                  setSubmitSuccess(null);
                  saveMutation.mutate(values);
                })}
              >
                {submitError && (
                  <Alert variant="destructive">
                    <AlertTitle>Không thể lưu cấu hình</AlertTitle>
                    <AlertDescription>{submitError}</AlertDescription>
                  </Alert>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="providerType">Nhà cung cấp danh tính</Label>
                    <select
                      id="providerType"
                      {...form.register('providerType')}
                      className="h-11 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none"
                    >
                      {IDP_PROVIDER_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {IDP_PROVIDER_LABELS[type]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="displayName">Tên hiển thị trên nút đăng nhập</Label>
                    <Input
                      id="displayName"
                      {...form.register('displayName')}
                      placeholder="Ví dụ: Đăng nhập Google phòng khám"
                      aria-invalid={Boolean(form.formState.errors.displayName)}
                    />
                    {form.formState.errors.displayName && (
                      <p className="text-xs text-nt-crimson-ink">
                        {form.formState.errors.displayName.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="clientId">Mã ứng dụng (Client ID)</Label>
                    <Input
                      id="clientId"
                      {...form.register('clientId')}
                      className="font-mono text-xs"
                      aria-invalid={Boolean(form.formState.errors.clientId)}
                    />
                    {form.formState.errors.clientId && (
                      <p className="text-xs text-nt-crimson-ink">
                        {form.formState.errors.clientId.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="clientSecret">Khóa bí mật (Client Secret)</Label>
                    <Input
                      id="clientSecret"
                      type="password"
                      autoComplete="new-password"
                      {...form.register('clientSecret')}
                      placeholder="Nhập khóa bí mật mới"
                      aria-invalid={Boolean(form.formState.errors.clientSecret)}
                    />
                    {form.formState.errors.clientSecret && (
                      <p className="text-xs text-nt-crimson-ink">
                        {form.formState.errors.clientSecret.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="emailDomain">Tên miền email doanh nghiệp</Label>
                    <Input
                      id="emailDomain"
                      {...form.register('emailDomain')}
                      placeholder="Ví dụ: benhvien.vn"
                      aria-invalid={Boolean(form.formState.errors.emailDomain)}
                    />
                    {form.formState.errors.emailDomain && (
                      <p className="text-xs text-nt-crimson-ink">
                        {form.formState.errors.emailDomain.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="discoveryUrl">
                      Đường dẫn cấu hình (Discovery URL)
                      {requiresDiscovery ? ' *' : ' (không bắt buộc)'}
                    </Label>
                    <Input
                      id="discoveryUrl"
                      type="url"
                      {...form.register('discoveryUrl')}
                      placeholder="https://login.example.com/.well-known/openid-configuration"
                      aria-invalid={Boolean(form.formState.errors.discoveryUrl)}
                    />
                    {form.formState.errors.discoveryUrl && (
                      <p className="text-xs text-nt-crimson-ink">
                        {form.formState.errors.discoveryUrl.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  {configured && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowEditForm(false)}
                    >
                      Hủy
                    </Button>
                  )}
                  <Button type="submit" disabled={saveMutation.isPending}>
                    {saveMutation.isPending ? 'Đang lưu…' : 'Lưu cấu hình'}
                  </Button>
                </div>
              </form>
            </ArchitecturalPaneContent>
          </ArchitecturalPane>
        )}
      </div>

      <ConfirmDialog
        open={deleteDialogOpen}
        onCancel={() => {
          setDeleteDialogOpen(false);
          setDeleteError(null);
        }}
        onConfirm={() => {
          setDeleteError(null);
          deleteMutation.mutate();
        }}
        title="Gỡ cấu hình nhà cung cấp danh tính"
        description="Nhân sự sẽ không thể tiếp tục đăng nhập bằng tài khoản doanh nghiệp liên kết cho đến khi cấu hình lại."
        confirmLabel="Xác nhận gỡ cấu hình"
        variant="destructive"
        isPending={deleteMutation.isPending}
        errorMessage={deleteError}
      />
    </main>
  );
}
