'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { QueryErrorBanner } from '@/components/ui/query-error-banner';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { isNotificationTemplateCode, READ_ONLY_BADGE_TEXT } from './notifications-model';
import type { NotificationTemplateCode, NotificationTemplateItem } from './notifications.schema';
import { TemplateEditor } from './template-editor';

export interface TemplatePaneProps {
  templates: NotificationTemplateItem[] | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  onRetry?: () => void;
  isRetrying?: boolean;
  selectedCode: NotificationTemplateCode;
  onSelectTemplate: (code: NotificationTemplateCode) => void;
  onTemplateSaved: (template: NotificationTemplateItem) => void;
}

/**
 * Split-pane notification template manager: left list of built-in template
 * codes distinguishing default vs customized rows, right read-only or editable
 * template editor.
 */
export function TemplatePane({
  templates,
  isLoading,
  errorMessage,
  onRetry,
  isRetrying,
  selectedCode,
  onSelectTemplate,
  onTemplateSaved,
}: TemplatePaneProps) {
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [pendingTemplateCode, setPendingTemplateCode] = useState<NotificationTemplateCode | null>(
    null
  );
  const selectedTemplate = templates?.find((template) => template.templateCode === selectedCode);

  const handleRequestSelectTemplate = (code: NotificationTemplateCode) => {
    if (code === selectedCode) {
      return;
    }
    if (isEditorDirty) {
      setPendingTemplateCode(code);
      return;
    }
    onSelectTemplate(code);
  };

  return (
    <section aria-label="Mẫu thông báo" className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-nt-ink">Mẫu thông báo</h2>
        <p className="text-xs text-nt-ink-muted">
          Quản lý nội dung mẫu thông báo theo cơ sở. Thay đổi chỉ có hiệu lực với các thông báo gửi
          sau khi lưu.
        </p>
      </div>

      {errorMessage ? (
        <QueryErrorBanner
          message={errorMessage}
          onRetry={onRetry}
          isRetrying={isRetrying}
          data-testid="template-list-error"
        />
      ) : isLoading && !templates ? (
        <FormPaneSkeleton fields={4} showActions label="Đang tải mẫu thông báo…" />
      ) : !templates || templates.length === 0 ? (
        <p className="rounded-nt-pane border border-nt-rule bg-nt-surface p-4 text-sm text-nt-ink-muted">
          Chưa có mẫu thông báo.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <nav
            aria-label="Danh sách mẫu thông báo"
            data-testid="template-list"
            className="rounded-nt-pane border border-nt-rule bg-nt-surface p-2"
          >
            <ul className="space-y-1">
              {templates.map((template) => {
                const active = template.templateCode === selectedCode;
                const code = template.templateCode;
                return (
                  <li key={code}>
                    <Button
                      type="button"
                      variant="ghost"
                      data-testid={`template-option-${code}`}
                      aria-pressed={active}
                      onClick={() => {
                        if (isNotificationTemplateCode(code)) {
                          handleRequestSelectTemplate(code);
                        }
                      }}
                      className={cn(
                        'h-auto w-full flex-col items-start justify-start gap-1 border px-2.5 py-2 text-left font-normal whitespace-normal',
                        active
                          ? 'border-nt-brand bg-nt-brand-wash hover:bg-nt-brand-wash'
                          : 'border-transparent hover:border-nt-rule hover:bg-nt-well'
                      )}
                    >
                      <span className="block text-sm font-medium text-nt-ink">
                        {template.templateName}
                      </span>
                      <span className="block font-mono text-[11px] text-nt-ink-muted">{code}</span>
                      <span className="flex flex-wrap gap-1 pt-0.5">
                        {template.customized ? (
                          <span className="rounded-nt-control border border-nt-brand-border bg-nt-surface px-1.5 py-0.5 text-[10px] font-semibold text-nt-brand">
                            Tùy chỉnh
                          </span>
                        ) : (
                          <span className="rounded-nt-control border border-nt-rule bg-nt-well px-1.5 py-0.5 text-[10px] font-medium text-nt-ink-muted">
                            Mặc định
                          </span>
                        )}
                        {code === 'APT_CONFIRMATION' && (
                          <span className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-1.5 py-0.5 text-[10px] font-semibold text-nt-amber-ink">
                            {READ_ONLY_BADGE_TEXT}
                          </span>
                        )}
                      </span>
                    </Button>
                  </li>
                );
              })}
            </ul>
          </nav>

          {selectedTemplate ? (
            <TemplateEditor
              key={selectedTemplate.templateCode}
              template={selectedTemplate}
              onSaved={onTemplateSaved}
              onDirtyChange={setIsEditorDirty}
            />
          ) : (
            <div className="rounded-nt-pane border border-nt-rule bg-nt-surface p-4 text-sm text-nt-ink-muted">
              Chọn một mẫu thông báo để xem nội dung.
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={pendingTemplateCode !== null}
        onCancel={() => setPendingTemplateCode(null)}
        onConfirm={() => {
          if (pendingTemplateCode) {
            const nextCode = pendingTemplateCode;
            setPendingTemplateCode(null);
            setIsEditorDirty(false);
            onSelectTemplate(nextCode);
          }
        }}
        title="Bỏ các thay đổi chưa lưu?"
        description="Bạn có các thay đổi chưa được lưu trong mẫu thông báo hiện tại. Nếu chuyển sang mẫu khác, các thay đổi này sẽ bị mất."
        cancelLabel="Tiếp tục chỉnh sửa"
        confirmLabel="Bỏ thay đổi"
        variant="warning"
      />
    </section>
  );
}
