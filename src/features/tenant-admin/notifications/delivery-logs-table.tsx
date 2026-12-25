'use client';

import { Fragment, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ScrollableRegion } from '@/components/ui/scrollable-region';
import { TableSkeleton } from '@/components/ui/skeleton';
import { SlideOverDrawer } from '@/features/tenant-admin/components/slide-over-drawer';
import { TablePagination } from '@/features/tenant-admin/components/table-pagination';
import { clampPage, type PageSize, type PaginatedResult } from '@/lib/bff/pagination';
import { cn } from '@/lib/utils';

import {
  NOTIFICATION_LOGS_EMPTY_MESSAGE,
  formatNotificationTimestamp,
  getChannelLabel,
  getLogStatusLabel,
  resolveTemplateName,
} from './notifications-model';
import type { NotificationLogItem, NotificationTemplateItem } from './notifications.schema';

export interface DeliveryLogsTableProps {
  data: PaginatedResult<NotificationLogItem> | undefined;
  templates: readonly NotificationTemplateItem[];
  isLoading: boolean;
  errorMessage: string | null;
  page: number;
  size: PageSize;
  onPageChange: (nextPage: number) => void;
  onSizeChange: (nextSize: PageSize) => void;
}

/**
 * Delivery audit log table. Resolves template codes to tenant template names
 * with a mono code subtitle, labels PUSH/SMS successes as Đã ghi nhận, exposes
 * expandable error messages, and opens messagePayload in a detail drawer.
 */
export function DeliveryLogsTable({
  data,
  templates,
  isLoading,
  errorMessage,
  page,
  size,
  onPageChange,
  onSizeChange,
}: DeliveryLogsTableProps) {
  const [expandedErrorIds, setExpandedErrorIds] = useState<string[]>([]);
  const [selectedLog, setSelectedLog] = useState<NotificationLogItem | null>(null);

  if (errorMessage) {
    return (
      <Alert variant="destructive" data-testid="notification-logs-error">
        <AlertDescription>{errorMessage}</AlertDescription>
      </Alert>
    );
  }

  if (isLoading && !data) {
    return <TableSkeleton rows={5} columns={5} label="Đang tải nhật ký gửi thông báo…" />;
  }

  if (!data) {
    return null;
  }

  if (data.items.length === 0) {
    return (
      <section
        data-testid="notification-logs-empty"
        className="rounded-nt-pane border border-nt-rule bg-nt-surface p-6 text-sm text-nt-ink-muted"
      >
        {NOTIFICATION_LOGS_EMPTY_MESSAGE}
      </section>
    );
  }

  const toggleError = (id: string) => {
    setExpandedErrorIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  const selectedTemplateName = selectedLog
    ? resolveTemplateName(selectedLog.templateCode, templates)
    : '';

  return (
    <section className="overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface focus-within:overflow-visible">
      <ScrollableRegion aria-label="Bảng nhật ký gửi thông báo" className="rounded-t-nt-pane">
        <table className="min-w-full divide-y divide-nt-rule text-sm">
          <caption className="sr-only">Nhật ký gửi thông báo</caption>
          <thead>
            <tr className="bg-nt-well text-left text-xs uppercase tracking-wide text-nt-ink-muted">
              <th scope="col" className="px-3 py-2 font-semibold">
                Thời gian
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Người nhận
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Kênh gửi
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Mẫu thông báo
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Trạng thái
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Phiếu / Lịch hẹn
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Lỗi
              </th>
              <th scope="col" className="px-3 py-2 font-semibold">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-nt-rule">
            {data.items.map((row) => {
              const templateName = resolveTemplateName(row.templateCode, templates);
              const showCodeSubtitle = templateName !== row.templateCode;
              const statusLabel = getLogStatusLabel(row.channel, row.status);
              const isExpanded = expandedErrorIds.includes(row.id);
              const isRecorded = row.status === 'SUCCESS' && row.channel !== 'EMAIL';
              return (
                <Fragment key={row.id}>
                  <tr
                    data-testid="notification-log-row"
                    data-status={row.status}
                    data-channel={row.channel}
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-tabular text-xs text-nt-ink-muted">
                      {formatNotificationTimestamp(row.sentAt)}
                    </td>
                    <td className="px-3 py-2 text-nt-ink">{row.recipientContact || '—'}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-nt-ink">
                      {getChannelLabel(row.channel)}
                    </td>
                    <td className="px-3 py-2">
                      {showCodeSubtitle ? (
                        <>
                          <div className="font-medium text-nt-ink">{templateName}</div>
                          <div className="font-mono text-xs text-nt-ink-muted">
                            {row.templateCode}
                          </div>
                        </>
                      ) : (
                        <div className="font-mono text-xs text-nt-ink">{row.templateCode}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span
                        data-testid="log-status-badge"
                        className={cn(
                          'inline-flex items-center rounded-nt-control border px-2 py-0.5 text-xs font-semibold',
                          row.status === 'FAILED'
                            ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
                            : isRecorded
                              ? 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink'
                              : 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
                        )}
                      >
                        {statusLabel}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {row.ticketCode || row.appointmentCode ? (
                        <div className="space-y-0.5 font-mono text-xs text-nt-ink">
                          {row.ticketCode && <div>{row.ticketCode}</div>}
                          {row.appointmentCode && <div>{row.appointmentCode}</div>}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {row.errorMessage ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          aria-expanded={isExpanded}
                          onClick={() => toggleError(row.id)}
                          className="px-2 text-xs font-medium text-nt-crimson-ink underline-offset-2 hover:underline"
                        >
                          {isExpanded ? 'Ẩn lỗi' : 'Xem lỗi'}
                        </Button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="min-h-[32px] px-2.5"
                        onClick={() => setSelectedLog(row)}
                      >
                        Chi tiết
                      </Button>
                    </td>
                  </tr>
                  {isExpanded && row.errorMessage && (
                    <tr data-testid="notification-log-error-row" className="bg-nt-crimson-wash/40">
                      <td colSpan={8} className="px-3 py-2 text-xs text-nt-crimson-ink">
                        {row.errorMessage}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </ScrollableRegion>

      <TablePagination
        page={clampPage(page, data.totalPages)}
        size={size}
        totalElements={data.totalElements}
        totalPages={data.totalPages}
        onPageChange={onPageChange}
        onSizeChange={onSizeChange}
      />

      <SlideOverDrawer
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title="Chi tiết nhật ký gửi thông báo"
        description="Thông tin chi tiết và nội dung đã ghi nhận cho lần gửi này."
      >
        {selectedLog && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-3 gap-y-2">
              <dt className="text-xs font-medium text-nt-ink-muted">Người nhận</dt>
              <dd className="text-nt-ink">{selectedLog.recipientContact || '—'}</dd>
              <dt className="text-xs font-medium text-nt-ink-muted">Kênh gửi</dt>
              <dd className="text-nt-ink">{getChannelLabel(selectedLog.channel)}</dd>
              <dt className="text-xs font-medium text-nt-ink-muted">Mẫu thông báo</dt>
              <dd className="space-y-0.5">
                <div className="text-nt-ink">{selectedTemplateName}</div>
                {selectedTemplateName !== selectedLog.templateCode && (
                  <div className="font-mono text-xs text-nt-ink-muted">
                    {selectedLog.templateCode}
                  </div>
                )}
              </dd>
              <dt className="text-xs font-medium text-nt-ink-muted">Trạng thái</dt>
              <dd className="text-nt-ink">
                {getLogStatusLabel(selectedLog.channel, selectedLog.status)}
              </dd>
              <dt className="text-xs font-medium text-nt-ink-muted">Thời gian</dt>
              <dd className="font-tabular text-xs text-nt-ink">
                {formatNotificationTimestamp(selectedLog.sentAt)}
              </dd>
              {(selectedLog.ticketCode || selectedLog.appointmentCode) && (
                <>
                  <dt className="text-xs font-medium text-nt-ink-muted">Phiếu / Lịch hẹn</dt>
                  <dd className="space-y-0.5 font-mono text-xs text-nt-ink">
                    {selectedLog.ticketCode && <div>{selectedLog.ticketCode}</div>}
                    {selectedLog.appointmentCode && <div>{selectedLog.appointmentCode}</div>}
                  </dd>
                </>
              )}
              {selectedLog.errorMessage && (
                <>
                  <dt className="text-xs font-medium text-nt-ink-muted">Lỗi</dt>
                  <dd className="text-xs text-nt-crimson-ink">{selectedLog.errorMessage}</dd>
                </>
              )}
            </dl>

            <div className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-nt-ink-muted">
                Nội dung đã gửi
              </h3>
              <ScrollableRegion
                aria-label="Nội dung thông báo đã gửi"
                className="rounded-nt-pane border border-nt-rule bg-nt-well"
              >
                <pre
                  data-testid="log-message-payload"
                  className="whitespace-pre-wrap p-3 font-mono text-xs leading-relaxed text-nt-ink"
                >
                  {selectedLog.messagePayload || '—'}
                </pre>
              </ScrollableRegion>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </section>
  );
}
