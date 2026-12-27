'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAsString, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/features/tenant-admin/components/confirm-dialog';
import {
  NUQS_OPTIONS,
  readQueryErrorMessage,
} from '@/features/tenant-admin/shared/tenant-admin-helpers';
import {
  parseTenantAdminResponse,
  TenantAdminApiError,
} from '@/features/tenant-admin/tenant-admin-api';
import {
  DEFAULT_PAGE_SIZE,
  clampPage,
  type PageSize,
  type PaginatedResult,
} from '@/lib/bff/pagination';

import { DeliveryLogsTable } from './delivery-logs-table';
import { NotificationsFilterToolbar } from './notifications-filters';
import {
  DEFAULT_TEMPLATE_CODE,
  NOTIFICATION_BANNER_TEXT,
  NOTIFICATION_LOGS_ERROR_FALLBACK,
  REMINDER_CONFIRM_DESCRIPTION,
  REMINDER_CONFIRM_TITLE,
  REMINDER_SWEEP_ERROR_FALLBACK,
  TEMPLATE_LIST_ERROR_FALLBACK,
  buildNotificationLogsQueryString,
  buildNotificationUrlPatch,
  parseNotificationFilterState,
  type RawNotificationUrlState,
} from './notifications-model';
import type {
  NotificationLogItem,
  NotificationTemplateCode,
  NotificationTemplateItem,
  ReminderDispatchSummary,
} from './notifications.schema';
import { TemplatePane } from './template-pane';

const notificationQueryParsers = {
  recipient: parseAsString,
  ticketCode: parseAsString,
  channel: parseAsString,
  status: parseAsString,
  templateCode: parseAsString,
  page: parseAsString,
  size: parseAsString,
  template: parseAsString,
};

export interface NotificationsScreenProps {
  tenantSlug: string;
}

/**
 * Tenant Administrator notifications screen at `/<tenantSlug>/tenant/notifications`.
 * Synchronizes ISS-008 `nuqs` URL state, debounces text filters at 300 ms,
 * manages the split-pane template editor, renders delivery audit logs with
 * truthful PUSH/SMS labels, and runs the manual reminder sweep with zero polling.
 */
export function NotificationsScreen({ tenantSlug }: NotificationsScreenProps) {
  const queryClient = useQueryClient();
  const [rawState, setRawState] = useQueryStates(notificationQueryParsers, NUQS_OPTIONS);
  const filters = useMemo(() => parseNotificationFilterState(rawState), [rawState]);
  const urlPatch = useMemo(() => buildNotificationUrlPatch(rawState, filters), [rawState, filters]);
  const lastAppliedPatchKey = useRef('');

  const [recipientInput, setRecipientInput] = useState(filters.recipient ?? '');
  const [syncedRecipient, setSyncedRecipient] = useState(filters.recipient);
  const [ticketCodeInput, setTicketCodeInput] = useState(filters.ticketCode ?? '');
  const [syncedTicketCode, setSyncedTicketCode] = useState(filters.ticketCode);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderSummary, setReminderSummary] = useState<ReminderDispatchSummary | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);

  if (syncedRecipient !== filters.recipient) {
    setSyncedRecipient(filters.recipient);
    setRecipientInput(filters.recipient ?? '');
  }
  if (syncedTicketCode !== filters.ticketCode) {
    setSyncedTicketCode(filters.ticketCode);
    setTicketCodeInput(filters.ticketCode ?? '');
  }

  useEffect(() => {
    const patchKey = JSON.stringify(urlPatch);
    if (patchKey === '{}') {
      lastAppliedPatchKey.current = '';
      return;
    }
    if (lastAppliedPatchKey.current === patchKey) {
      return;
    }
    lastAppliedPatchKey.current = patchKey;
    void setRawState(urlPatch);
  }, [urlPatch, setRawState]);

  useEffect(() => {
    const next = recipientInput.trim() || null;
    if (next === (filters.recipient ?? null)) {
      return;
    }
    const timer = window.setTimeout(() => {
      void setRawState({ recipient: next, page: null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [recipientInput, filters.recipient, setRawState]);

  useEffect(() => {
    const next = ticketCodeInput.trim() || null;
    if (next === (filters.ticketCode ?? null)) {
      return;
    }
    const timer = window.setTimeout(() => {
      void setRawState({ ticketCode: next, page: null });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [ticketCodeInput, filters.ticketCode, setRawState]);

  const templatesQuery = useQuery({
    queryKey: ['tenant-notification-templates', tenantSlug],
    queryFn: async () => {
      const response = await fetch('/api/tenant/notifications/templates', { cache: 'no-store' });
      return parseTenantAdminResponse<NotificationTemplateItem[]>(
        response,
        TEMPLATE_LIST_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const listQueryString = useMemo(() => buildNotificationLogsQueryString(filters), [filters]);

  const logsQuery = useQuery({
    queryKey: ['tenant-notification-logs', tenantSlug, listQueryString],
    queryFn: async () => {
      const response = await fetch(`/api/tenant/notifications/logs?${listQueryString}`, {
        cache: 'no-store',
      });
      return parseTenantAdminResponse<PaginatedResult<NotificationLogItem>>(
        response,
        NOTIFICATION_LOGS_ERROR_FALLBACK
      );
    },
    retry: false,
  });

  const reminderMutation = useMutation({
    mutationFn: async () => {
      const response = await fetch('/api/tenant/notifications/reminders/run', {
        method: 'POST',
      });
      return parseTenantAdminResponse<ReminderDispatchSummary>(
        response,
        REMINDER_SWEEP_ERROR_FALLBACK
      );
    },
    onSuccess: async (summary) => {
      setReminderSummary(summary);
      setReminderError(null);
      setReminderOpen(false);
      await logsQuery.refetch();
    },
    onError: (error) => {
      setReminderError(
        error instanceof TenantAdminApiError ? error.message : REMINDER_SWEEP_ERROR_FALLBACK
      );
    },
  });

  useEffect(() => {
    const result = logsQuery.data;
    if (!result) {
      return;
    }
    const clampedPage = clampPage(filters.page, result.totalPages);
    if (clampedPage !== filters.page) {
      void setRawState({ page: clampedPage <= 1 ? null : String(clampedPage) });
    }
  }, [logsQuery.data, filters.page, setRawState]);

  const updateFilters = useCallback(
    (patch: Partial<RawNotificationUrlState>) => {
      void setRawState({ ...patch, page: null });
    },
    [setRawState]
  );

  const handlePageChange = (nextPage: number) => {
    void setRawState({ page: nextPage <= 1 ? null : String(nextPage) });
  };

  const handleSizeChange = (nextSize: PageSize) => {
    void setRawState({
      size: nextSize === DEFAULT_PAGE_SIZE ? null : String(nextSize),
      page: null,
    });
  };

  const handleSelectTemplate = (code: NotificationTemplateCode) => {
    void setRawState({ template: code === DEFAULT_TEMPLATE_CODE ? null : code });
  };

  const handleTemplateSaved = (saved: NotificationTemplateItem) => {
    queryClient.setQueryData<NotificationTemplateItem[]>(
      ['tenant-notification-templates', tenantSlug],
      (current) =>
        current
          ? current.map((item) => (item.templateCode === saved.templateCode ? saved : item))
          : [saved]
    );
  };

  const openReminderDialog = () => {
    setReminderError(null);
    setReminderOpen(true);
  };

  const closeReminderDialog = () => {
    if (reminderMutation.isPending) {
      return;
    }
    setReminderOpen(false);
    setReminderError(null);
  };

  const confirmReminderSweep = () => {
    setReminderError(null);
    reminderMutation.mutate();
  };

  const templates = templatesQuery.data ?? [];
  const selectedTemplateCode = filters.template ?? DEFAULT_TEMPLATE_CODE;
  const templateErrorMessage = readQueryErrorMessage(
    templatesQuery.error,
    TEMPLATE_LIST_ERROR_FALLBACK
  );
  const logsErrorMessage = readQueryErrorMessage(logsQuery.error, NOTIFICATION_LOGS_ERROR_FALLBACK);

  return (
    <div className="space-y-6">
      <NotificationsFilterToolbar
        recipientInput={recipientInput}
        ticketCodeInput={ticketCodeInput}
        channel={filters.channel}
        status={filters.status}
        templateCode={filters.templateCode}
        templates={templates}
        onRecipientInputChange={setRecipientInput}
        onTicketCodeInputChange={setTicketCodeInput}
        onChannelChange={(value) => updateFilters({ channel: value })}
        onStatusChange={(value) => updateFilters({ status: value })}
        onTemplateCodeChange={(value) => updateFilters({ templateCode: value })}
      />

      <TemplatePane
        templates={templatesQuery.data}
        isLoading={templatesQuery.isLoading}
        errorMessage={templateErrorMessage}
        onRetry={() => void templatesQuery.refetch()}
        isRetrying={templatesQuery.isFetching}
        selectedCode={selectedTemplateCode}
        onSelectTemplate={handleSelectTemplate}
        onTemplateSaved={handleTemplateSaved}
      />

      <section aria-label="Nhật ký gửi thông báo" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-nt-ink">Nhật ký gửi thông báo</h2>
            <p className="text-xs text-nt-ink-muted">
              Sắp xếp mới nhất trước. Nhật ký chỉ hỗ trợ lọc theo người nhận, mã phiếu, kênh gửi,
              trạng thái và mẫu thông báo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              data-testid="logs-refresh-button"
              onClick={() => {
                void logsQuery.refetch();
              }}
            >
              Làm mới
            </Button>
            <Button type="button" data-testid="reminder-sweep-button" onClick={openReminderDialog}>
              {REMINDER_CONFIRM_TITLE}
            </Button>
          </div>
        </div>

        <div
          role="note"
          data-testid="notification-banner"
          className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash px-3 py-2 text-sm leading-relaxed text-nt-amber-ink"
        >
          {NOTIFICATION_BANNER_TEXT}
        </div>

        {reminderSummary && (
          <p
            role="status"
            data-testid="reminder-result"
            className="rounded-nt-control border border-nt-moss-border bg-nt-moss-wash px-3 py-2 text-sm text-nt-moss-ink"
          >
            {`Đã quét nhắc lịch hẹn: 24 giờ: ${reminderSummary.reminders24hSent}, 1 giờ: ${reminderSummary.reminders1hSent}, thất bại: ${reminderSummary.failedCount}.`}
          </p>
        )}

        <DeliveryLogsTable
          data={logsQuery.data}
          templates={templates}
          isLoading={logsQuery.isLoading}
          errorMessage={logsErrorMessage}
          onRetry={() => void logsQuery.refetch()}
          isRetrying={logsQuery.isFetching}
          page={filters.page}
          size={filters.size}
          onPageChange={handlePageChange}
          onSizeChange={handleSizeChange}
        />
      </section>

      <ConfirmDialog
        open={reminderOpen}
        onCancel={closeReminderDialog}
        onConfirm={confirmReminderSweep}
        title={REMINDER_CONFIRM_TITLE}
        description={REMINDER_CONFIRM_DESCRIPTION}
        confirmLabel={REMINDER_CONFIRM_TITLE}
        variant="warning"
        isPending={reminderMutation.isPending}
        errorMessage={reminderError}
      />
    </div>
  );
}
