'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { cn } from '@/lib/utils';

import { READ_ONLY_BADGE_TEXT } from './notifications-model';
import {
  NOTIFICATION_TEMPLATE_CODES,
  type NotificationTemplateCode,
  type NotificationTemplateItem,
} from './notifications.schema';
import { TemplateEditor } from './template-editor';

export interface TemplatePaneProps {
  templates: NotificationTemplateItem[] | undefined;
  isLoading: boolean;
  errorMessage: string | null;
  selectedCode: NotificationTemplateCode;
  onSelectTemplate: (code: NotificationTemplateCode) => void;
  onTemplateSaved: (template: NotificationTemplateItem) => void;
}

/**
 * Split-pane notification template workspace: left list of built-in template
 * codes distinguishing default vs customized rows, right read-only or editable
 * template editor.
 */
export function TemplatePane({
  templates,
  isLoading,
  errorMessage,
  selectedCode,
  onSelectTemplate,
  onTemplateSaved,
}: TemplatePaneProps) {
  const selectedTemplate = templates?.find((template) => template.templateCode === selectedCode);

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
        <Alert variant="destructive" data-testid="template-list-error">
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : isLoading && !templates ? (
        <p role="status" className="text-sm text-nt-ink-muted">
          Đang tải mẫu thông báo…
        </p>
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
                    <button
                      type="button"
                      data-testid={`template-option-${code}`}
                      aria-pressed={active}
                      onClick={() => {
                        const matchedCode = NOTIFICATION_TEMPLATE_CODES.find(
                          (item) => item === code
                        );
                        if (matchedCode) {
                          onSelectTemplate(matchedCode);
                        }
                      }}
                      className={cn(
                        'w-full space-y-1 rounded-nt-control border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand/30',
                        active
                          ? 'border-nt-brand-border bg-nt-brand-wash'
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
                    </button>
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
            />
          ) : (
            <div className="rounded-nt-pane border border-nt-rule bg-nt-surface p-4 text-sm text-nt-ink-muted">
              Chọn một mẫu thông báo để xem nội dung.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
