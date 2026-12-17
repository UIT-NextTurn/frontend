'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, CheckCircle2, Clock, ShieldCheck, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import {
  tenantRegistrationSchema,
  type TenantRegistrationInput,
} from '@/features/platform/registration.schema';

interface RegistrationSuccessData {
  tenantCode: string;
  tenantName: string;
  adminEmail: string;
  status: string;
}

interface RegistrationErrorPayload {
  errorCode?: string;
  message?: string;
  data?: Record<string, string>;
}

const KNOWN_FIELDS = new Set<keyof TenantRegistrationInput>([
  'tenantName',
  'tenantCode',
  'adminEmail',
  'adminFullName',
  'phoneNumber',
  'logoUrl',
  'initialPassword',
]);

/**
 * Public Tenant Registration screen (`/register`).
 * Uses Operational mode `--nt-*` tokens in a two-column desktop layout: left
 * approval workflow timeline, right two-group registration form, and a
 * dedicated `Chờ phê duyệt` confirmation sheet with zero auto-login or polling.
 */
export function TenantRegistrationScreen() {
  const [submitted, setSubmitted] = useState<RegistrationSuccessData | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<TenantRegistrationInput>({
    resolver: zodResolver(tenantRegistrationSchema),
    mode: 'onChange',
    defaultValues: {
      tenantName: '',
      tenantCode: '',
      logoUrl: '',
      adminEmail: '',
      adminFullName: '',
      phoneNumber: '',
      initialPassword: '',
    },
  });

  const onSubmit = async (values: TenantRegistrationInput) => {
    setFormError(null);

    try {
      const response = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });

      const payload = (await response.json()) as
        { success: true; data: RegistrationSuccessData } | RegistrationErrorPayload;

      if (!response.ok) {
        const err = payload as RegistrationErrorPayload;
        if (err.data) {
          for (const [field, message] of Object.entries(err.data)) {
            if (KNOWN_FIELDS.has(field as keyof TenantRegistrationInput)) {
              setError(field as keyof TenantRegistrationInput, { message });
            }
          }
        }
        setFormError(
          err.message ?? 'Không thể gửi hồ sơ đăng ký cơ sở. Vui lòng kiểm tra lại và thử lại.'
        );
        return;
      }

      const data = (payload as { success: true; data: RegistrationSuccessData }).data;
      setSubmitted(data);
    } catch {
      setFormError('Không thể kết nối đến hệ thống đăng ký. Vui lòng thử lại sau.');
    }
  };

  if (submitted) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-nt-paper px-4 py-10 text-nt-ink">
        <section
          data-registration-confirmation="true"
          className="w-full max-w-lg space-y-5 rounded-nt-pane border border-nt-rule bg-nt-surface p-6 sm:p-8"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-nt-control bg-nt-amber-wash text-nt-amber-ink">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-xl font-bold leading-snug text-nt-ink">
                  Đã tiếp nhận hồ sơ đăng ký cơ sở
                </h1>
                <p className="text-sm text-nt-ink-muted">
                  Hồ sơ của bạn đang chờ quản trị viên nền tảng phê duyệt.
                </p>
              </div>
            </div>
            <SemanticStatusBadge status="PENDING_APPROVAL" />
          </div>

          <dl className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-nt-ink-muted">Tên cơ sở</dt>
              <dd className="font-semibold text-nt-ink">{submitted.tenantName}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-nt-ink-muted">Mã cơ sở</dt>
              <dd className="font-mono font-semibold text-nt-brand">{submitted.tenantCode}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-nt-ink-muted">Email quản trị viên</dt>
              <dd className="font-mono text-xs font-medium text-nt-ink">{submitted.adminEmail}</dd>
            </div>
          </dl>

          <div className="space-y-2 rounded-nt-control border border-nt-rule bg-nt-well p-4 text-sm text-nt-ink-muted">
            <p className="font-semibold text-nt-ink">Các bước tiếp theo</p>
            <p>
              Quản trị viên nền tảng sẽ xem xét hồ sơ và gửi thông báo kích hoạt đến email{' '}
              <span className="font-mono text-nt-ink">{submitted.adminEmail}</span>. Sau khi cơ sở
              được phê duyệt, bạn có thể đăng nhập bằng mã cơ sở{' '}
              <span className="font-mono font-semibold text-nt-ink">{submitted.tenantCode}</span>.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-nt-control bg-nt-brand px-5 text-sm font-semibold text-nt-on-brand hover:bg-nt-brand-strong"
            >
              Về trang đăng nhập
            </Link>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-nt-paper text-nt-ink">
      <div className="mx-auto grid min-h-screen max-w-6xl lg:grid-cols-[400px_1fr]">
        {/* Left Approval Workflow Timeline */}
        <aside className="flex flex-col justify-between bg-nt-rail-tenant p-8 text-nt-on-brand">
          <div className="space-y-8">
            <div className="space-y-2">
              <p className="text-sm font-semibold text-nt-brand-border">NextTurn</p>
              <h1 className="text-2xl font-bold leading-snug">Đăng ký cơ sở mới trên nền tảng</h1>
              <p className="text-sm leading-relaxed text-nt-brand-wash/85">
                Khởi tạo không gian quản lý lịch hẹn và hàng đợi trực tuyến cho cơ sở của bạn. Hồ sơ
                sẽ được quản trị viên nền tảng xét duyệt trước khi mở hoạt động.
              </p>
            </div>

            <ol className="space-y-5 text-sm">
              <li className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control bg-nt-brand text-nt-on-brand">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-semibold">1. Điền thông tin cơ sở và quản trị viên</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-nt-brand-wash/80">
                    Chọn Mã cơ sở duy nhất dùng cho đường dẫn đặt lịch và cổng nhân sự.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control bg-nt-brand text-nt-on-brand">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-semibold">2. Chờ phê duyệt hồ sơ</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-nt-brand-wash/80">
                    Quản trị viên nền tảng xác minh thông tin cơ sở và cấp hạn ngạch chuẩn.
                  </p>
                </div>
              </li>
              <li className="flex items-start gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control bg-nt-brand text-nt-on-brand">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="font-semibold">3. Kích hoạt và vận hành</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-nt-brand-wash/80">
                    Nhận email xác nhận, thiết lập dịch vụ, nhân sự và điểm tiếp đón QR.
                  </p>
                </div>
              </li>
            </ol>
          </div>

          <div className="mt-8 border-t border-nt-brand/40 pt-5 text-xs text-nt-brand-wash/80">
            Đã có tài khoản cơ sở?{' '}
            <Link href="/login" className="font-semibold text-nt-on-brand underline">
              Đăng nhập cổng nhân sự
            </Link>
          </div>
        </aside>

        {/* Right Two-Group Registration Form */}
        <section className="flex items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-2xl rounded-nt-pane border border-nt-rule bg-nt-surface p-6 sm:p-8">
            <h2 className="text-xl font-bold text-nt-ink">Hồ sơ đăng ký cơ sở</h2>
            <p className="mt-1 text-sm text-nt-ink-muted">
              Các trường đánh dấu (*) là bắt buộc. Mã cơ sở không thể thay đổi sau khi tạo.
            </p>

            {formError ? (
              <div
                role="alert"
                className="mt-4 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3.5 text-sm text-nt-crimson-ink"
              >
                {formError}
              </div>
            ) : null}

            <form
              onSubmit={(e) => void handleSubmit(onSubmit)(e)}
              className="mt-6 space-y-6"
              noValidate
            >
              {/* Group 1: Facility Identity */}
              <fieldset className="space-y-4">
                <legend className="flex items-center gap-2 text-sm font-semibold text-nt-ink">
                  <Building2 className="h-4 w-4 text-nt-brand" aria-hidden="true" />
                  <span>Thông tin định danh cơ sở</span>
                </legend>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label
                      htmlFor="reg-tenant-name"
                      className="block text-sm font-medium text-nt-ink"
                    >
                      Tên cơ sở *
                    </label>
                    <input
                      id="reg-tenant-name"
                      type="text"
                      {...register('tenantName')}
                      placeholder="Phòng khám Đa khoa Sài Gòn"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.tenantName ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.tenantName.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="reg-tenant-code"
                      className="block text-sm font-medium text-nt-ink"
                    >
                      Mã cơ sở *
                    </label>
                    <input
                      id="reg-tenant-code"
                      type="text"
                      {...register('tenantCode')}
                      placeholder="pk-sai-gon"
                      className="font-mono min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    <p className="text-xs text-nt-ink-subtle">
                      3–30 ký tự gồm chữ thường, chữ số và dấu gạch ngang.
                    </p>
                    {errors.tenantCode ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.tenantCode.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="reg-logo-url" className="block text-sm font-medium text-nt-ink">
                      Đường dẫn logo (không bắt buộc)
                    </label>
                    <input
                      id="reg-logo-url"
                      type="url"
                      {...register('logoUrl')}
                      placeholder="https://cdn.example.vn/logo.png"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.logoUrl ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.logoUrl.message}
                      </p>
                    ) : null}
                  </div>
                </div>
              </fieldset>

              {/* Group 2: Tenant Administrator Contact */}
              <fieldset className="space-y-4 border-t border-nt-rule pt-5">
                <legend className="flex items-center gap-2 text-sm font-semibold text-nt-ink">
                  <UserCheck className="h-4 w-4 text-nt-brand" aria-hidden="true" />
                  <span>Thông tin Quản trị viên cơ sở</span>
                </legend>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="reg-admin-email"
                      className="block text-sm font-medium text-nt-ink"
                    >
                      Email quản trị *
                    </label>
                    <input
                      id="reg-admin-email"
                      type="email"
                      {...register('adminEmail')}
                      placeholder="admin@saigonclinic.vn"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.adminEmail ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.adminEmail.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="reg-admin-name"
                      className="block text-sm font-medium text-nt-ink"
                    >
                      Họ tên quản trị viên
                    </label>
                    <input
                      id="reg-admin-name"
                      type="text"
                      {...register('adminFullName')}
                      placeholder="Trần Thị Mai"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.adminFullName ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.adminFullName.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="reg-phone" className="block text-sm font-medium text-nt-ink">
                      Số điện thoại liên hệ *
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      {...register('phoneNumber')}
                      placeholder="0912345678"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.phoneNumber ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.phoneNumber.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="reg-password" className="block text-sm font-medium text-nt-ink">
                      Mật khẩu khởi tạo (không bắt buộc)
                    </label>
                    <input
                      id="reg-password"
                      type="password"
                      {...register('initialPassword')}
                      placeholder="Để trống để thiết lập qua email"
                      className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
                    />
                    {errors.initialPassword ? (
                      <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
                        {errors.initialPassword.message}
                      </p>
                    ) : null}
                  </div>
                </div>
              </fieldset>

              <div className="flex items-center justify-end gap-3 border-t border-nt-rule pt-5">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex min-h-11 items-center justify-center rounded-nt-control bg-nt-brand px-6 text-sm font-semibold text-nt-on-brand transition-colors hover:bg-nt-brand-strong disabled:opacity-60"
                >
                  {isSubmitting ? 'Đang gửi hồ sơ...' : 'Gửi hồ sơ đăng ký'}
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </main>
  );
}
