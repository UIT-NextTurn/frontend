'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  TriangleExclamationPoint,
  ArrowRight,
  Ban,
  Clock,
  CornerDownRight,
  LoaderCircle,
  RefreshCw,
  SearchX,
  CircleX,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import {
  type InactiveTenantStatus,
  inactiveTenantStatusSchema,
  type TenantVerifyInput,
  tenantVerifyResponseDataSchema,
  tenantVerifySchema,
} from '@/features/auth/tenant-verify.schema';
import {
  describeReturnDestination,
  type LoginRedirectReason,
  sanitizeNextPath,
} from '@/lib/auth/login-redirect';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';

const verifySuccessEnvelopeSchema = z.object({
  success: z.literal(true),
  data: tenantVerifyResponseDataSchema,
});

const verifyErrorEnvelopeSchema = z.object({
  success: z.literal(false),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  tenantStatus: inactiveTenantStatusSchema.optional(),
  data: z.record(z.string(), z.string()).nullable().optional(),
});

interface AlertBannerState {
  variant: 'warning' | 'destructive';
  icon: 'clock' | 'ban' | 'x' | 'warning' | 'search';
  title: string;
  description: string;
  retryable?: boolean;
}

const inactiveTenantAlerts: Record<InactiveTenantStatus, AlertBannerState> = {
  PENDING_APPROVAL: {
    variant: 'warning',
    icon: 'clock',
    title: 'Cơ sở đang chờ phê duyệt',
    description:
      'Hồ sơ đăng ký cơ sở này đang chờ Quản trị viên nền tảng xét duyệt. Vui lòng kiểm tra lại sau hoặc liên hệ bộ phận hỗ trợ nền tảng.',
  },
  SUSPENDED: {
    variant: 'destructive',
    icon: 'ban',
    title: 'Cơ sở đang tạm ngưng',
    description:
      'Cơ sở này hiện đang tạm ngưng hoạt động trên nền tảng. Vui lòng liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng.',
  },
  REJECTED: {
    variant: 'destructive',
    icon: 'x',
    title: 'Đăng ký cơ sở không được phê duyệt',
    description:
      'Yêu cầu đăng ký cơ sở này đã bị từ chối. Vui lòng liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng để biết thêm chi tiết.',
  },
};

const genericInactiveAlert: AlertBannerState = {
  variant: 'warning',
  icon: 'warning',
  title: 'Cơ sở chưa sẵn sàng đăng nhập',
  description:
    'Cơ sở này hiện chưa ở trạng thái hoạt động. Vui lòng kiểm tra lại mã cơ sở hoặc liên hệ bộ phận hỗ trợ nền tảng.',
};

const unknownTenantAlert: AlertBannerState = {
  variant: 'destructive',
  icon: 'search',
  title: 'Không tìm thấy cơ sở',
  description:
    'Mã cơ sở bạn nhập không tồn tại hoặc đã ngừng sử dụng. Vui lòng kiểm tra lại chính tả hoặc liên hệ Quản trị viên cơ sở.',
};

const retryableSystemAlert: AlertBannerState = {
  variant: 'destructive',
  icon: 'warning',
  title: 'Không thể kết nối đến nền tảng xác thực',
  description: 'Dịch vụ đăng nhập hiện tạm thời gián đoạn. Vui lòng kiểm tra kết nối và thử lại.',
  retryable: true,
};

function renderAlertIcon(icon: AlertBannerState['icon']) {
  switch (icon) {
    case 'clock':
      return <Clock className="h-4 w-4" aria-hidden="true" />;
    case 'ban':
      return <Ban className="h-4 w-4" aria-hidden="true" />;
    case 'x':
      return <CircleX className="h-4 w-4" aria-hidden="true" />;
    case 'search':
      return <SearchX className="h-4 w-4" aria-hidden="true" />;
    case 'warning':
      return <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />;
  }
}

export interface TenantSelectionFormProps {
  initialTenantCode?: string;
  reason?: LoginRedirectReason;
  nextPath?: string;
  canRetryResume?: boolean;
  onRedirect?: (url: string) => void;
}

function defaultRedirect(url: string) {
  window.location.assign(url);
}

export function TenantSelectionForm({
  initialTenantCode,
  reason,
  nextPath,
  canRetryResume = false,
  onRedirect,
}: TenantSelectionFormProps) {
  const [isPending, setIsPending] = useState(false);
  const [bannerAlert, setBannerAlert] = useState<AlertBannerState | null>(null);

  const safeNextPath = sanitizeNextPath(nextPath);
  const returnDestinationLabel = describeReturnDestination(safeNextPath);
  const resumeHref = safeNextPath
    ? `/api/auth/resume?next=${encodeURIComponent(safeNextPath)}`
    : '/api/auth/resume';

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<TenantVerifyInput>({
    resolver: zodResolver(tenantVerifySchema),
    defaultValues: {
      tenantCode: initialTenantCode?.trim() ?? '',
    },
  });

  async function onSubmit(values: TenantVerifyInput) {
    setBannerAlert(null);
    setIsPending(true);
    try {
      const response = await fetch('/api/auth/tenant/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          tenantCode: values.tenantCode,
          ...(safeNextPath ? { next: safeNextPath } : {}),
        }),
      });

      const payload: unknown = await response.json();
      const parsed = verifySuccessEnvelopeSchema.safeParse(payload);
      if (response.ok && parsed.success && isSafeHttpUrl(parsed.data.data.loginUrl)) {
        const redirectTarget = onRedirect ?? defaultRedirect;
        redirectTarget(parsed.data.data.loginUrl);
        return;
      }

      const parsedError = verifyErrorEnvelopeSchema.safeParse(payload);
      const errorCode = parsedError.success ? parsedError.data.errorCode : undefined;

      if (errorCode === 'SYS_002') {
        const fieldMessage =
          parsedError.data?.data?.tenantCode ??
          parsedError.data?.message ??
          'Mã cơ sở không đúng định dạng.';
        setError('tenantCode', { type: 'server', message: fieldMessage });
        return;
      }

      if (errorCode === 'AUTH_004') {
        const status = parsedError.data?.tenantStatus;
        setBannerAlert(status ? inactiveTenantAlerts[status] : genericInactiveAlert);
        return;
      }

      if (response.status === 404 || errorCode === 'AUTH_003') {
        setBannerAlert(unknownTenantAlert);
        return;
      }

      setBannerAlert(retryableSystemAlert);
    } catch {
      setBannerAlert(retryableSystemAlert);
    } finally {
      setIsPending(false);
    }
  }

  const errorMessage = errors.tenantCode?.message;

  return (
    <Card className="w-full max-w-[460px]">
      <CardHeader className="space-y-3">
        <div className="space-y-1">
          <CardTitle as="h1">Đăng nhập nhân sự</CardTitle>
          <CardDescription>
            Nhập mã cơ sở để chuyển đến cổng đăng nhập dành cho Quản trị viên cơ sở và Nhân viên
            quầy.
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {reason === 'expired' && !bannerAlert ? (
          <Alert variant="destructive" data-testid="session-expired-banner">
            <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">Phiên làm việc đã hết hạn</AlertTitle>
            <AlertDescription>
              Phiên đăng nhập trước đó đã hết hạn. Vui lòng đăng nhập lại để tiếp tục công việc.
            </AlertDescription>
          </Alert>
        ) : null}

        {reason === 'unavailable' && !bannerAlert ? (
          <Alert variant="destructive" data-testid="session-unavailable-banner">
            <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h2">Dịch vụ xác thực tạm thời gián đoạn</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>
                Không thể làm mới phiên làm việc do nền tảng xác thực đang tạm thời gián đoạn. Vui
                lòng thử lại sau giây lát hoặc đăng nhập lại bên dưới.
              </p>
              {canRetryResume ? (
                <Button asChild variant="secondary" size="default">
                  <a href={resumeHref}>
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                    Thử lại / Tiếp tục phiên
                  </a>
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {bannerAlert ? (
          <Alert variant={bannerAlert.variant}>
            {renderAlertIcon(bannerAlert.icon)}
            <AlertTitle as="h2">{bannerAlert.title}</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{bannerAlert.description}</p>
              {bannerAlert.retryable ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="default"
                  disabled={isPending}
                  onClick={() => void handleSubmit(onSubmit)()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Thử lại
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        {safeNextPath ? (
          <div
            data-testid="return-route-notice"
            className="flex items-start gap-2.5 rounded-nt-pane border border-nt-rule bg-nt-well px-3.5 py-2.5 text-xs leading-relaxed text-nt-ink-muted"
          >
            <CornerDownRight
              className="mt-0.5 h-4 w-4 shrink-0 text-nt-ink-muted"
              aria-hidden="true"
            />
            <p className="min-w-0 break-words">
              Sau khi đăng nhập, bạn sẽ quay lại:{' '}
              {returnDestinationLabel ? (
                <span className="font-semibold text-nt-ink">{returnDestinationLabel}</span>
              ) : null}{' '}
              <span className="inline-block rounded-nt-instrument border border-nt-rule bg-nt-surface px-1.5 py-0.5 font-mono text-[11px] font-medium text-nt-brand">
                {safeNextPath}
              </span>
            </p>
          </div>
        ) : null}

        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <FormField
            id="tenantCode"
            label="Mã cơ sở"
            required
            error={errorMessage}
            errorRole="alert"
            hint="Từ 3–30 ký tự gồm chữ thường không dấu, số và dấu gạch ngang (-)."
            className="space-y-2"
          >
            <Input
              type="text"
              placeholder="pk-alpha"
              autoComplete="organization"
              autoCapitalize="none"
              spellCheck={false}
              required
              disabled={isPending}
              className="font-mono"
              {...register('tenantCode')}
            />
          </FormField>

          <Button type="submit" size="lg" className="w-full" disabled={isPending}>
            {isPending ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Đang xác minh...
              </>
            ) : (
              <>
                <span>Tiếp tục</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>
        </form>
      </CardContent>

      <CardFooter className="bg-nt-well text-xs text-nt-ink-muted">
        Quên mã cơ sở? Liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng.
      </CardFooter>
    </Card>
  );
}
