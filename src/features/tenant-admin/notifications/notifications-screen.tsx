'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { parseAsStringLiteral, useQueryStates } from 'nuqs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';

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
import { clampPage, type PageSize, type PaginatedResult } from '@/lib/bff/pagination';
import {
  SEARCH_DEBOUNCE_LIMIT,
  parseAsPage,
  parseAsPageSize,
  parseAsTrimmedString,
  useCanonicalizeQueryState,
} from '@/lib/nuqs/admin-parsers';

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
  type NotificationFilterState,
} from './notifications-model';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_TEMPLATE_CODES,
  type NotificationLogItem,
  type NotificationTemplateCode,
  type NotificationTemplateItem,
  type ReminderDispatchSummary,
} from './notifications.schema';
import { TemplatePane } from './template-pane';

const notificationQueryParsers = {
  recipient: parseAsTrimmedString,
  ticketCode: parseAsTrimmedString,
  channel: parseAsStringLiteral(NOTIFICATION_CHANNELS),
  status: parseAsStringLiteral(NOTIFICATION_DELIVERY_STATUSES),
  templateCode: parseAsTrimmedString,
  page: parseAsPage,
  size: parseAsPageSize,
  template: parseAsStringLiteral(NOTIFICATION_TEMPLATE_CODES).withDefault(DEFAULT_TEMPLATE_CODE),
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
  const [filters, setFilters] = useQueryStates(notificationQueryParsers, NUQS_OPTIONS);

  const [settledRecipient, setSettledRecipient] = useState(filters.recipient);
  const [settledTicketCode, setSettledTicketCode] = useState(filters.ticketCode);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderSummary, setReminderSummary] = useState<ReminderDispatchSummary | null>(null);
  const [reminderError, setReminderError] = useState<string | null>(null);

  const settledFilters = useMemo<NotificationFilterState>(
    () => ({
      ...filters,
      recipient: settledRecipient,
      ticketCode: settledTicketCode,
    }),
    [filters, settledRecipient, settledTicketCode]
  );

  useCanonicalizeQueryState(notificationQueryParsers, settledFilters, setFilters);

  const handleRecipientInputChange = useCallback(
    (nextValue: string) => {
      const nextRecipient = nextValue.trim() ? nextValue : null;
      void setFilters(
        { recipient: nextRecipient, page: 1 },
        { limitUrlUpdates: SEARCH_DEBOUNCE_LIMIT }
      ).then((searchParams) => {
        flushSync(() => {
          setSettledRecipient(parseAsTrimmedString.parse(searchParams.get('recipient') ?? ''));
        });
      });
    },
    [setFilters]
  );

  const handleTicketCodeInputChange = useCallback(
    (nextValue: string) => {
      const nextTicketCode = nextValue.trim() ? nextValue : null;
      void setFilters(
        { ticketCode: nextTicketCode, page: 1 },
        { limitUrlUpdates: SEARCH_DEBOUNCE_LIMIT }
      ).then((searchParams) => {
        flushSync(() => {
          setSettledTicketCode(parseAsTrimmedString.parse(searchParams.get('ticketCode') ?? ''));
        });
      });
    },
    [setFilters]
  );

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

  const listQueryString = useMemo(
    () => buildNotificationLogsQueryString(settledFilters),
    [settledFilters]
  );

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
      void setFilters({ page: clampedPage });
    }
  }, [logsQuery.data, filters.page, setFilters]);

  const updateFilters = useCallback(
    (patch: Partial<NotificationFilterState>) => {
      void setFilters({ ...patch, page: 1 });
    },
    [setFilters]
  );

  const handlePageChange = (nextPage: number) => {
    void setFilters({ page: nextPage });
  };

  const handleSizeChange = (nextSize: PageSize) => {
    void setFilters({
      size: nextSize,
      page: 1,
    });
  };

  const handleSelectTemplate = (code: NotificationTemplateCode) => {
    void setFilters({ template: code });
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
  const selectedTemplateCode = filters.template;
  const templateErrorMessage = readQueryErrorMessage(
    templatesQuery.error,
    TEMPLATE_LIST_ERROR_FALLBACK
  );
  const logsErrorMessage = readQueryErrorMessage(logsQuery.error, NOTIFICATION_LOGS_ERROR_FALLBACK);

  return (
    <div className="space-y-6">
      <NotificationsFilterToolbar
        recipientInput={filters.recipient ?? ''}
        ticketCodeInput={filters.ticketCode ?? ''}
        channel={filters.channel}
        status={filters.status}
        templateCode={filters.templateCode}
        templates={templates}
        onRecipientInputChange={handleRecipientInputChange}
        onTicketCodeInputChange={handleTicketCodeInputChange}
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
