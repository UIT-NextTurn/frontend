'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';

import {
  DEFAULT_TEMPLATE_CODE,
  READ_ONLY_BADGE_TEXT,
  findUnknownPlaceholders,
  getChannelLabel,
  getPlaceholderChips,
  getRecipientHint,
  getTemplateDefaultContent,
  insertPlaceholder,
  isNotificationTemplateCode,
  supportsSubjectTemplate,
} from './notifications-model';
import {
  upsertNotificationTemplateSchema,
  type NotificationTemplateCode,
  type NotificationTemplateItem,
} from './notifications.schema';

export interface TemplateEditorProps {
  template: NotificationTemplateItem;
  onSaved: (template: NotificationTemplateItem) => void;
}

const SAVE_ERROR_FALLBACK = 'Không thể lưu mẫu thông báo. Vui lòng thử lại.';

const templateEditorSchema = upsertNotificationTemplateSchema.extend({
  subjectTemplate: z.string().trim().max(255, 'Tiêu đề không được vượt quá 255 ký tự.'),
});

type TemplateEditorFormValues = z.infer<typeof templateEditorSchema>;

function resolveTemplateCode(template: NotificationTemplateItem): NotificationTemplateCode {
  return isNotificationTemplateCode(template.templateCode)
    ? template.templateCode
    : DEFAULT_TEMPLATE_CODE;
}

/**
 * Split-pane template editor. Hides `isActive` (always saves `true`), keeps
 * `channel` read-only, locks `APT_CONFIRMATION`, renders `subjectTemplate` only
 * for the three subject-bearing templates, and exposes exact ISS-008 placeholder
 * chips with non-blocking unknown-key warnings and default-content helpers.
 */
export function TemplateEditor({ template, onSaved }: TemplateEditorProps) {
  const code = resolveTemplateCode(template);
  const isReadOnly = code === 'APT_CONFIRMATION';
  const includeSubject = supportsSubjectTemplate(code);
  const chips = getPlaceholderChips(code);

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    setError,
    clearErrors,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<TemplateEditorFormValues>({
    resolver: zodResolver(templateEditorSchema),
    defaultValues: {
      templateName: template.templateName,
      subjectTemplate: template.subjectTemplate ?? '',
      bodyTemplate: template.bodyTemplate,
    },
  });

  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [showDefaultPreview, setShowDefaultPreview] = useState(false);
  const pendingCursorRef = useRef<number | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const bodyDraft = watch('bodyTemplate');
  const subjectDraft = watch('subjectTemplate');

  useEffect(() => {
    const cursor = pendingCursorRef.current;
    if (cursor === null) {
      return;
    }
    pendingCursorRef.current = null;
    const textarea = bodyRef.current;
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(cursor, cursor);
    }
  }, [bodyDraft]);

  const unknownPlaceholders = isReadOnly
    ? []
    : findUnknownPlaceholders(code, subjectDraft, bodyDraft);

  const defaults = getTemplateDefaultContent(code);

  const handleInsertPlaceholder = (placeholder: string) => {
    const textarea = bodyRef.current;
    const currentBody = getValues('bodyTemplate');
    const selectionStart = textarea?.selectionStart ?? currentBody.length;
    const selectionEnd = textarea?.selectionEnd ?? selectionStart;
    const result = insertPlaceholder(currentBody, placeholder, selectionStart, selectionEnd);
    pendingCursorRef.current = result.cursor;
    setValue('bodyTemplate', result.value, { shouldDirty: true });
    clearErrors('bodyTemplate');
  };

  const handleShowDefaultPreview = () => {
    setShowDefaultPreview((current) => !current);
  };

  const handleCopyDefaultIntoDraft = () => {
    const current = getValues();
    reset({
      templateName: defaults.templateName,
      subjectTemplate: includeSubject ? (defaults.subjectTemplate ?? '') : current.subjectTemplate,
      bodyTemplate: defaults.bodyTemplate,
    });
    setSaveError(null);
    setSaveStatus(null);
    setCopyStatus('Đã sao chép nội dung mặc định vào bản nháp.');
  };

  const handleSave = handleSubmit(
    async (values) => {
      if (isReadOnly) {
        return;
      }

      setSaveError(null);
      setSaveStatus(null);

      try {
        const payload: Record<string, unknown> = {
          templateName: values.templateName.trim(),
          channel: template.channel,
          bodyTemplate: values.bodyTemplate,
          isActive: true,
        };
        if (includeSubject) {
          const subject = values.subjectTemplate.trim();
          payload.subjectTemplate = subject ? subject : null;
        }

        const response = await fetch(
          `/api/tenant/notifications/templates/${encodeURIComponent(code)}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
        const saved = await parseTenantAdminResponse<NotificationTemplateItem>(
          response,
          SAVE_ERROR_FALLBACK
        );

        reset({
          templateName: saved.templateName,
          subjectTemplate: saved.subjectTemplate ?? '',
          bodyTemplate: saved.bodyTemplate,
        });
        setCopyStatus(null);
        onSaved(saved);
        setSaveStatus('Đã lưu mẫu thông báo.');
      } catch (error) {
        if (error instanceof TenantAdminApiError) {
          setSaveError(error.message);
          if (error.fieldErrors) {
            clearErrors();
            if (error.fieldErrors.templateName) {
              setError('templateName', {
                type: 'server',
                message: error.fieldErrors.templateName,
              });
            }
            if (error.fieldErrors.subjectTemplate) {
              setError('subjectTemplate', {
                type: 'server',
                message: error.fieldErrors.subjectTemplate,
              });
            }
            if (error.fieldErrors.bodyTemplate) {
              setError('bodyTemplate', {
                type: 'server',
                message: error.fieldErrors.bodyTemplate,
              });
            }
          }
        } else {
          setSaveError(SAVE_ERROR_FALLBACK);
        }
      }
    },
    () => {
      setSaveError(null);
      setSaveStatus(null);
    }
  );

  const inputClassName =
    'h-10 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none read-only:bg-nt-well read-only:text-nt-ink-muted';

  const bodyRegistration = register('bodyTemplate');
  const { ref: registerBodyRef, ...bodyField } = bodyRegistration;

  return (
    <section
      aria-label="Trình soạn mẫu thông báo"
      data-testid="template-editor"
      data-readonly={isReadOnly ? 'true' : 'false'}
      className="min-w-0 space-y-4 rounded-nt-pane border border-nt-rule bg-nt-surface p-4"
    >
      <header className="space-y-2 border-b border-nt-rule pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-nt-ink">{template.templateName}</h3>
          <span className="rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-0.5 font-mono text-xs text-nt-ink-muted">
            {code}
          </span>
          {template.customized ? (
            <span className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2 py-0.5 text-xs font-semibold text-nt-brand">
              Tùy chỉnh
            </span>
          ) : (
            <span className="rounded-nt-control border border-nt-rule bg-nt-well px-2 py-0.5 text-xs font-medium text-nt-ink-muted">
              Mặc định
            </span>
          )}
          {isReadOnly && (
            <span
              data-testid="template-unapplied-badge"
              className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-2 py-0.5 text-xs font-semibold text-nt-amber-ink"
            >
              {READ_ONLY_BADGE_TEXT}
            </span>
          )}
        </div>
        <p data-testid="recipient-hint" className="text-xs leading-relaxed text-nt-ink-muted">
          {getRecipientHint(code)}
        </p>
      </header>

      {isReadOnly && (
        <div
          role="note"
          data-testid="template-readonly-note"
          className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs leading-relaxed text-nt-amber-ink"
        >
          Mẫu này chưa được áp dụng: email xác nhận lịch hẹn đang dùng mẫu HTML cố định. Nội dung
          bên dưới chỉ để tham khảo và không thể chỉnh sửa.
        </div>
      )}

      <form
        className="space-y-4"
        data-testid="template-editor-form"
        onSubmit={handleSave}
        noValidate
      >
        <div className="space-y-1">
          <label
            htmlFor="notification-template-name"
            className="block text-xs font-medium text-nt-ink-muted"
          >
            Tên mẫu thông báo
          </label>
          <Input
            id="notification-template-name"
            aria-label="Tên mẫu thông báo"
            readOnly={isReadOnly}
            {...register('templateName')}
            className={inputClassName}
          />
          {errors.templateName?.message && (
            <p
              role="alert"
              data-testid="template-field-error-templateName"
              className="text-xs text-nt-crimson-ink"
            >
              {errors.templateName.message}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label
            htmlFor="notification-template-channel"
            className="block text-xs font-medium text-nt-ink-muted"
          >
            Kênh gửi
          </label>
          <Input
            id="notification-template-channel"
            aria-label="Kênh gửi"
            value={getChannelLabel(template.channel)}
            readOnly
            className={inputClassName}
          />
          <p className="text-[11px] text-nt-ink-muted">
            Kênh gửi được cố định theo luồng gửi thông báo và không thể thay đổi.
          </p>
        </div>

        {includeSubject && (
          <div className="space-y-1">
            <label
              htmlFor="notification-template-subject"
              className="block text-xs font-medium text-nt-ink-muted"
            >
              Tiêu đề
            </label>
            <Input
              id="notification-template-subject"
              aria-label="Tiêu đề"
              readOnly={isReadOnly}
              {...register('subjectTemplate')}
              className={inputClassName}
            />
            {errors.subjectTemplate?.message && (
              <p
                role="alert"
                data-testid="template-field-error-subjectTemplate"
                className="text-xs text-nt-crimson-ink"
              >
                {errors.subjectTemplate.message}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1">
          <label
            htmlFor="notification-template-body"
            className="block text-xs font-medium text-nt-ink-muted"
          >
            Nội dung
          </label>
          <textarea
            id="notification-template-body"
            aria-label="Nội dung"
            ref={(node) => {
              bodyRef.current = node;
              registerBodyRef(node);
            }}
            readOnly={isReadOnly}
            rows={8}
            {...bodyField}
            className="w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 py-2 text-sm leading-relaxed text-nt-ink focus:border-nt-brand focus:outline-none read-only:bg-nt-well read-only:text-nt-ink-muted"
          />
          {errors.bodyTemplate?.message && (
            <p
              role="alert"
              data-testid="template-field-error-bodyTemplate"
              className="text-xs text-nt-crimson-ink"
            >
              {errors.bodyTemplate.message}
            </p>
          )}
        </div>

        {!isReadOnly && chips.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-nt-ink-muted">Ký hiệu giữ chỗ có thể chèn</p>
            <ul className="flex flex-wrap gap-1.5">
              {chips.map((key) => (
                <li key={key}>
                  <button
                    type="button"
                    aria-label={`Chèn {{${key}}}`}
                    onClick={() => handleInsertPlaceholder(key)}
                    className="rounded-nt-instrument border border-nt-rule-strong bg-nt-well px-2 py-1 font-mono text-xs text-nt-ink transition-colors hover:border-nt-brand-border hover:bg-nt-brand-wash focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30"
                  >
                    {`{{${key}}}`}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {!isReadOnly && unknownPlaceholders.length > 0 && (
          <p
            role="alert"
            data-testid="unknown-placeholder-warning"
            className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-xs leading-relaxed text-nt-amber-ink"
          >
            {`Cảnh báo: có ký hiệu giữ chỗ không xác định: ${unknownPlaceholders
              .map((key) => `{{${key}}}`)
              .join(', ')}. Hệ thống sẽ giữ nguyên các ký hiệu này khi gửi.`}
          </p>
        )}

        {saveError && (
          <Alert variant="destructive" data-testid="template-save-error" role="alert">
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}

        {saveStatus && (
          <p
            role="status"
            data-testid="template-save-status"
            className="rounded-nt-control border border-nt-moss-border bg-nt-moss-wash px-3 py-2 text-xs text-nt-moss-ink"
          >
            {saveStatus}
          </p>
        )}

        {copyStatus && (
          <p
            role="status"
            data-testid="template-copy-status"
            className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-3 py-2 text-xs text-nt-brand"
          >
            {copyStatus}
          </p>
        )}

        {!isReadOnly && (
          <div className="flex flex-wrap items-center gap-2 border-t border-nt-rule pt-3">
            <Button type="submit" disabled={isSubmitting}>
              Lưu mẫu thông báo
            </Button>
            <Button type="button" variant="secondary" onClick={handleShowDefaultPreview}>
              Xem nội dung mặc định
            </Button>
            <Button type="button" variant="secondary" onClick={handleCopyDefaultIntoDraft}>
              Sao chép vào bản nháp
            </Button>
          </div>
        )}

        {!isReadOnly && showDefaultPreview && (
          <section
            data-testid="default-preview"
            aria-label="Nội dung mặc định"
            className="space-y-2 rounded-nt-pane border border-nt-rule bg-nt-well p-3 text-sm"
          >
            <h4 className="text-xs font-semibold uppercase tracking-wide text-nt-ink-muted">
              Nội dung mặc định
            </h4>
            <dl className="space-y-1 text-xs">
              <div>
                <dt className="font-medium text-nt-ink-muted">Tên mẫu</dt>
                <dd className="text-nt-ink">{defaults.templateName}</dd>
              </div>
              {includeSubject && defaults.subjectTemplate && (
                <div>
                  <dt className="font-medium text-nt-ink-muted">Tiêu đề</dt>
                  <dd className="text-nt-ink">{defaults.subjectTemplate}</dd>
                </div>
              )}
              <div>
                <dt className="font-medium text-nt-ink-muted">Nội dung</dt>
                <dd className="whitespace-pre-wrap text-nt-ink">{defaults.bodyTemplate}</dd>
              </div>
            </dl>
          </section>
        )}
      </form>
    </section>
  );
}
