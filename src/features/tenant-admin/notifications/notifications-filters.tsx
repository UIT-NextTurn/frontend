'use client';

import { Input } from '@/components/ui/input';

import { getChannelLabel, resolveTemplateName } from './notifications-model';
import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_TEMPLATE_CODES,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationTemplateItem,
} from './notifications.schema';

export interface NotificationsFilterToolbarProps {
  recipientInput: string;
  ticketCodeInput: string;
  channel: NotificationChannel | null;
  status: NotificationDeliveryStatus | null;
  templateCode: string | null;
  templates: readonly NotificationTemplateItem[];
  onRecipientInputChange: (value: string) => void;
  onTicketCodeInputChange: (value: string) => void;
  onChannelChange: (value: NotificationChannel | null) => void;
  onStatusChange: (value: NotificationDeliveryStatus | null) => void;
  onTemplateCodeChange: (value: string | null) => void;
}

const SELECT_CLASSNAME =
  'h-11 rounded-nt-control border border-nt-rule bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none';

/**
 * `nuqs`-backed delivery log filter toolbar. Only the ISS-008 notification log
 * URL keys are exposed; sort, direction, and date filters are intentionally
 * absent because the backend enforces `sentAt DESC` and has no date filter.
 */
export function NotificationsFilterToolbar({
  recipientInput,
  ticketCodeInput,
  channel,
  status,
  templateCode,
  templates,
  onRecipientInputChange,
  onTicketCodeInputChange,
  onChannelChange,
  onStatusChange,
  onTemplateCodeChange,
}: NotificationsFilterToolbarProps) {
  const hasCustomTemplateCode =
    templateCode !== null &&
    !(NOTIFICATION_TEMPLATE_CODES as readonly string[]).includes(templateCode);

  return (
    <section aria-label="Bộ lọc nhật ký gửi thông báo" className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-nt-pane border border-nt-rule bg-nt-surface p-3.5">
        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Người nhận</span>
          <Input
            type="text"
            aria-label="Người nhận"
            placeholder="Email hoặc số điện thoại"
            value={recipientInput}
            onChange={(event) => onRecipientInputChange(event.target.value)}
            className="w-[220px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Mã phiếu</span>
          <Input
            type="text"
            aria-label="Mã phiếu"
            placeholder="Ví dụ: A-001"
            value={ticketCodeInput}
            onChange={(event) => onTicketCodeInputChange(event.target.value)}
            className="w-[180px]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Kênh gửi</span>
          <select
            aria-label="Lọc theo kênh gửi"
            value={channel ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              onChannelChange(NOTIFICATION_CHANNELS.find((item) => item === value) ?? null);
            }}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả kênh</option>
            {NOTIFICATION_CHANNELS.map((option) => (
              <option key={option} value={option}>
                {getChannelLabel(option)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Trạng thái</span>
          <select
            aria-label="Trạng thái"
            value={status ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              onStatusChange(NOTIFICATION_DELIVERY_STATUSES.find((item) => item === value) ?? null);
            }}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả trạng thái</option>
            {NOTIFICATION_DELIVERY_STATUSES.map((option) => (
              <option key={option} value={option}>
                {option === 'SUCCESS' ? 'Thành công' : 'Thất bại'}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs font-medium text-nt-ink-muted">
          <span>Mẫu thông báo</span>
          <select
            aria-label="Lọc theo mẫu thông báo"
            value={templateCode ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              onTemplateCodeChange(value || null);
            }}
            className={SELECT_CLASSNAME}
          >
            <option value="">Tất cả mẫu</option>
            {hasCustomTemplateCode && templateCode && (
              <option value={templateCode}>{templateCode}</option>
            )}
            {NOTIFICATION_TEMPLATE_CODES.map((code) => (
              <option key={code} value={code}>
                {resolveTemplateName(code, templates)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}
