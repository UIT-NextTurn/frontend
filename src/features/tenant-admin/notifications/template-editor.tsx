'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';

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
  supportsSubjectTemplate,
} from './notifications-model';
import {
  NOTIFICATION_TEMPLATE_CODES,
  type NotificationTemplateCode,
  type NotificationTemplateItem,
} from './notifications.schema';

export interface TemplateEditorProps {
  template: NotificationTemplateItem;
  onSaved: (template: NotificationTemplateItem) => void;
}

type TemplateFieldName = 'templateName' | 'subjectTemplate' | 'bodyTemplate';
type TemplateFieldErrors = Partial<Record<TemplateFieldName, string>>;

const SAVE_ERROR_FALLBACK = 'Không thể lưu mẫu thông báo. Vui lòng thử lại.';

function resolveTemplateCode(template: NotificationTemplateItem): NotificationTemplateCode {
  return (
    NOTIFICATION_TEMPLATE_CODES.find((code) => code === template.templateCode) ??
    DEFAULT_TEMPLATE_CODE
  );
}

function validateDrafts(
  templateName: string,
  subjectTemplate: string,
  bodyTemplate: string,
  includeSubject: boolean
): TemplateFieldErrors {
  const errors: TemplateFieldErrors = {};
  const trimmedName = templateName.trim();
  if (!trimmedName) {
    errors.templateName = 'Tên mẫu thông báo không được để trống.';
  } else if (trimmedName.length > 150) {
    errors.templateName = 'Tên mẫu thông báo không được vượt quá 150 ký tự.';
  }

  if (includeSubject && subjectTemplate.trim().length > 255) {
    errors.subjectTemplate = 'Tiêu đề không được vượt quá 255 ký tự.';
  }

  if (!bodyTemplate.trim()) {
    errors.bodyTemplate = 'Nội dung không được để trống.';
  }

  return errors;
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

  const [templateNameDraft, setTemplateNameDraft] = useState(template.templateName);
  const [subjectDraft, setSubjectDraft] = useState(template.subjectTemplate ?? '');
  const [bodyDraft, setBodyDraft] = useState(template.bodyTemplate);
  const [fieldErrors, setFieldErrors] = useState<TemplateFieldErrors>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);
  const [showDefaultPreview, setShowDefaultPreview] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const pendingCursorRef = useRef<number | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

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
    const selectionStart = textarea?.selectionStart ?? bodyDraft.length;
    const selectionEnd = textarea?.selectionEnd ?? selectionStart;
    const result = insertPlaceholder(bodyDraft, placeholder, selectionStart, selectionEnd);
    pendingCursorRef.current = result.cursor;
    setBodyDraft(result.value);
    setFieldErrors((current) => ({ ...current, bodyTemplate: undefined }));
  };

  const handleShowDefaultPreview = () => {
    setShowDefaultPreview((current) => !current);
  };

  const handleCopyDefaultIntoDraft = () => {
    setTemplateNameDraft(defaults.templateName);
    if (includeSubject) {
      setSubjectDraft(defaults.subjectTemplate ?? '');
    }
    setBodyDraft(defaults.bodyTemplate);
    setFieldErrors({});
    setSaveError(null);
    setSaveStatus(null);
    setCopyStatus('Đã sao chép nội dung mặc định vào bản nháp.');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isReadOnly) {
      return;
    }

    const validationErrors = validateDrafts(
      templateNameDraft,
      subjectDraft,
      bodyDraft,
      includeSubject
    );
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setSaveError(null);
      setSaveStatus(null);
      return;
    }

    setFieldErrors({});
    setSaveError(null);
    setSaveStatus(null);
    setIsSaving(true);

    try {
      const payload: Record<string, unknown> = {
        templateName: templateNameDraft.trim(),
        channel: template.channel,
        bodyTemplate: bodyDraft,
        isActive: true,
      };
      if (includeSubject) {
        payload.subjectTemplate = subjectDraft.trim() ? subjectDraft.trim() : null;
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

      setTemplateNameDraft(saved.templateName);
      setSubjectDraft(saved.subjectTemplate ?? '');
      setBodyDraft(saved.bodyTemplate);
      setCopyStatus(null);
      onSaved(saved);
      setSaveStatus('Đã lưu mẫu thông báo.');
    } catch (error) {
      if (error instanceof TenantAdminApiError) {
        setSaveError(error.message);
        if (error.fieldErrors) {
          const mapped: TemplateFieldErrors = {};
          if (error.fieldErrors.templateName) {
            mapped.templateName = error.fieldErrors.templateName;
          }
          if (error.fieldErrors.subjectTemplate) {
            mapped.subjectTemplate = error.fieldErrors.subjectTemplate;
          }
          if (error.fieldErrors.bodyTemplate) {
            mapped.bodyTemplate = error.fieldErrors.bodyTemplate;
          }
          setFieldErrors(mapped);
        }
      } else {
        setSaveError(SAVE_ERROR_FALLBACK);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const inputClassName =
    'h-10 w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none read-only:bg-nt-well read-only:text-nt-ink-muted';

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
        onSubmit={handleSubmit}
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
            value={templateNameDraft}
            readOnly={isReadOnly}
            onChange={(event) => {
              setTemplateNameDraft(event.target.value);
              setFieldErrors((current) => ({ ...current, templateName: undefined }));
            }}
            className={inputClassName}
          />
          {fieldErrors.templateName && (
            <p
              role="alert"
              data-testid="template-field-error-templateName"
              className="text-xs text-nt-crimson-ink"
            >
              {fieldErrors.templateName}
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
              value={subjectDraft}
              readOnly={isReadOnly}
              onChange={(event) => {
                setSubjectDraft(event.target.value);
                setFieldErrors((current) => ({ ...current, subjectTemplate: undefined }));
              }}
              className={inputClassName}
            />
            {fieldErrors.subjectTemplate && (
              <p
                role="alert"
                data-testid="template-field-error-subjectTemplate"
                className="text-xs text-nt-crimson-ink"
              >
                {fieldErrors.subjectTemplate}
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
            ref={bodyRef}
            aria-label="Nội dung"
            value={bodyDraft}
            readOnly={isReadOnly}
            rows={8}
            onChange={(event) => {
              setBodyDraft(event.target.value);
              setFieldErrors((current) => ({ ...current, bodyTemplate: undefined }));
            }}
            className="w-full rounded-nt-control border border-nt-rule bg-nt-surface px-3 py-2 text-sm leading-relaxed text-nt-ink focus:border-nt-brand focus:outline-none read-only:bg-nt-well read-only:text-nt-ink-muted"
          />
          {fieldErrors.bodyTemplate && (
            <p
              role="alert"
              data-testid="template-field-error-bodyTemplate"
              className="text-xs text-nt-crimson-ink"
            >
              {fieldErrors.bodyTemplate}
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
                    className="rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-1 font-mono text-xs text-nt-ink transition-colors hover:border-nt-brand-border hover:bg-nt-brand-wash focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30"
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
            <Button type="submit" disabled={isSaving}>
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
