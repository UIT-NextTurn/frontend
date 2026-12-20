import {
  DEFAULT_PAGE_SIZE,
  normalizePageNumber,
  normalizePageSize,
  type PageSize,
} from '@/lib/bff/pagination';
import { formatBackendTimestamp, type FormatBackendTimestampOptions } from '@/lib/bff/timestamp';

import {
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_TEMPLATE_CODES,
  SUBJECT_TEMPLATE_CODES,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationTemplateCode,
  type NotificationTemplateItem,
} from './notifications.schema';

export const DEFAULT_TEMPLATE_CODE: NotificationTemplateCode = 'APT_CONFIRMATION';

export const NOTIFICATION_BANNER_TEXT =
  'Thông báo đẩy và SMS hiện chỉ ghi nhận nhật ký, chưa gửi thực tế. Email là kênh gửi khả dụng.';

export const READ_ONLY_BADGE_TEXT = 'Chưa được áp dụng';

export const REMINDER_CONFIRM_TITLE = 'Quét nhắc lịch hẹn';

export const REMINDER_CONFIRM_DESCRIPTION =
  'Hệ thống sẽ gửi nhắc lịch 24 giờ và 1 giờ cho các lịch hẹn đủ điều kiện.';

export const TEMPLATE_LIST_ERROR_FALLBACK = 'Không thể tải mẫu thông báo. Vui lòng thử lại.';
export const NOTIFICATION_LOGS_ERROR_FALLBACK =
  'Không thể tải nhật ký gửi thông báo. Vui lòng thử lại.';
export const NOTIFICATION_LOGS_EMPTY_MESSAGE =
  'Chưa có nhật ký gửi thông báo phù hợp với bộ lọc hiện tại.';
export const REMINDER_SWEEP_ERROR_FALLBACK = 'Không thể quét nhắc lịch hẹn. Vui lòng thử lại.';

export interface RawNotificationUrlState {
  recipient: string | null;
  ticketCode: string | null;
  channel: string | null;
  status: string | null;
  templateCode: string | null;
  page: string | null;
  size: string | null;
  template: string | null;
}

export interface NotificationFilterState {
  recipient: string | null;
  ticketCode: string | null;
  channel: NotificationChannel | null;
  status: NotificationDeliveryStatus | null;
  templateCode: string | null;
  page: number;
  size: PageSize;
  template: NotificationTemplateCode | null;
}

export type NotificationLogsQuery = {
  recipient?: string;
  ticketCode?: string;
  channel?: NotificationChannel;
  status?: NotificationDeliveryStatus;
  templateCode?: string;
};

const URL_KEYS: ReadonlyArray<keyof RawNotificationUrlState> = [
  'recipient',
  'ticketCode',
  'channel',
  'status',
  'templateCode',
  'page',
  'size',
  'template',
];

const PLACEHOLDER_CHIPS: Record<NotificationTemplateCode, readonly string[]> = {
  APT_CONFIRMATION: [],
  APT_REMINDER_24H: [
    'customer_name',
    'tenant_name',
    'appointment_code',
    'service_name',
    'appointment_time',
    'qr_token',
    'milestoneTitle',
    'milestoneIntro',
  ],
  APT_REMINDER_1H: [
    'customer_name',
    'tenant_name',
    'appointment_code',
    'service_name',
    'appointment_time',
    'qr_token',
    'milestoneTitle',
    'milestoneIntro',
  ],
  APPROACHING_TURN_ALERT: ['ticket_code', 'people_ahead', 'customer_name', 'service_name'],
  TICKET_CALLED_ALERT: [
    'ticket_code',
    'counter_label',
    'counter_staff_name',
    'customer_name',
    'service_name',
  ],
  FEEDBACK_SURVEY: [
    'customer_name',
    'service_name',
    'ticket_code',
    'tenant_name',
    'feedback_url',
    'feedback_token',
  ],
};

const REMINDER_PLACEHOLDER_ALIASES = [
  'customerName',
  'tenantName',
  'appointmentCode',
  'serviceName',
  'appointmentTime',
  'qrToken',
  'milestoneTitle',
  'milestoneIntro',
];

const RECIPIENT_HINTS: Record<NotificationTemplateCode, string> = {
  APT_CONFIRMATION:
    'Email xác nhận lịch hẹn được gửi tới email liên hệ của lịch hẹn. Với lịch hẹn Đặt cho người khác, email được gửi tới địa chỉ của người được đặt.',
  APT_REMINDER_24H:
    'Nhắc lịch được gửi tới email liên hệ của lịch hẹn. Với lịch hẹn Đặt cho người khác, email được gửi tới địa chỉ của người được đặt.',
  APT_REMINDER_1H:
    'Nhắc lịch được gửi tới email liên hệ của lịch hẹn. Với lịch hẹn Đặt cho người khác, email được gửi tới địa chỉ của người được đặt.',
  APPROACHING_TURN_ALERT:
    'Chỉ ghi nhận nhật ký Thông báo đẩy, chưa gửi thực tế tới thiết bị của khách hàng.',
  TICKET_CALLED_ALERT:
    'Chỉ ghi nhận nhật ký Thông báo đẩy, chưa gửi thực tế tới thiết bị của khách hàng.',
  FEEDBACK_SURVEY:
    'Khảo sát đánh giá được gửi tới email liên hệ của lịch hẹn. Với lịch hẹn Đặt cho người khác, email được gửi tới địa chỉ của người được đặt.',
};

export interface TemplateDefaultContent {
  templateName: string;
  subjectTemplate: string | null;
  bodyTemplate: string;
}

const DEFAULT_TEMPLATE_CONTENT: Record<NotificationTemplateCode, TemplateDefaultContent> = {
  APT_CONFIRMATION: {
    templateName: 'Xác nhận lịch hẹn',
    subjectTemplate: 'Xác nhận lịch hẹn {{service_name}} tại {{tenant_name}}',
    bodyTemplate:
      'Xin chào {{customer_name}}, lịch hẹn {{appointment_code}} cho dịch vụ {{service_name}} tại {{tenant_name}} đã được xác nhận. Vui lòng có mặt đúng giờ và xuất trình mã QR để làm thủ tục tiếp nhận.',
  },
  APT_REMINDER_24H: {
    templateName: 'Nhắc lịch hẹn trước 24 giờ',
    subjectTemplate: 'Nhắc lịch hẹn {{service_name}} tại {{tenant_name}}',
    bodyTemplate:
      'Xin chào {{customer_name}}, {{milestoneTitle}}: lịch hẹn {{appointment_code}} cho dịch vụ {{service_name}} sẽ diễn ra lúc {{appointment_time}} tại {{tenant_name}}. {{milestoneIntro}} Mã QR của bạn: {{qr_token}}.',
  },
  APT_REMINDER_1H: {
    templateName: 'Nhắc lịch hẹn trước 1 giờ',
    subjectTemplate: 'Sắp đến giờ hẹn {{service_name}} tại {{tenant_name}}',
    bodyTemplate:
      'Xin chào {{customer_name}}, {{milestoneTitle}}: lịch hẹn {{appointment_code}} cho dịch vụ {{service_name}} sẽ bắt đầu lúc {{appointment_time}} tại {{tenant_name}}. {{milestoneIntro}} Mã QR của bạn: {{qr_token}}.',
  },
  APPROACHING_TURN_ALERT: {
    templateName: 'Cảnh báo sắp đến lượt',
    subjectTemplate: null,
    bodyTemplate:
      'Xin chào {{customer_name}}, phiếu {{ticket_code}} của bạn cho dịch vụ {{service_name}} sắp đến lượt. Còn {{people_ahead}} người phía trước.',
  },
  TICKET_CALLED_ALERT: {
    templateName: 'Thông báo gọi số',
    subjectTemplate: null,
    bodyTemplate:
      'Mời {{customer_name}} với phiếu {{ticket_code}} cho dịch vụ {{service_name}} đến {{counter_label}}. Nhân viên phục vụ: {{counter_staff_name}}.',
  },
  FEEDBACK_SURVEY: {
    templateName: 'Khảo sát đánh giá trải nghiệm',
    subjectTemplate: 'Đánh giá trải nghiệm {{service_name}} tại {{tenant_name}}',
    bodyTemplate:
      'Xin chào {{customer_name}}, cảm ơn bạn đã sử dụng dịch vụ {{service_name}} tại {{tenant_name}}. Vui lòng đánh giá trải nghiệm của bạn cho phiếu {{ticket_code}} tại {{feedback_url}} (mã: {{feedback_token}}).',
  },
};

function normalizeOptionalText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parseEnumValue<T extends string>(
  options: readonly T[],
  value: string | null | undefined
): T | null {
  const normalized = normalizeOptionalText(value);
  if (!normalized) {
    return null;
  }
  return options.find((option) => option === normalized) ?? null;
}

function parseTemplateCode(value: string | null | undefined): NotificationTemplateCode | null {
  const normalized = normalizeOptionalText(value);
  if (!normalized || normalized === DEFAULT_TEMPLATE_CODE) {
    return null;
  }
  return NOTIFICATION_TEMPLATE_CODES.find((code) => code === normalized) ?? null;
}

/**
 * Sanitizes raw `nuqs` URL values into the canonical notification screen state.
 * Invalid channels, statuses, template codes, and malformed paging fall back
 * to defaults silently; the default selected template is cleared from the URL.
 */
export function parseNotificationFilterState(
  raw: RawNotificationUrlState
): NotificationFilterState {
  return {
    recipient: normalizeOptionalText(raw.recipient),
    ticketCode: normalizeOptionalText(raw.ticketCode),
    channel: parseEnumValue(NOTIFICATION_CHANNELS, raw.channel),
    status: parseEnumValue(NOTIFICATION_DELIVERY_STATUSES, raw.status),
    templateCode: normalizeOptionalText(raw.templateCode),
    page: normalizePageNumber(raw.page),
    size: normalizePageSize(raw.size),
    template: parseTemplateCode(raw.template),
  };
}

/**
 * Computes the partial `nuqs` update that clears defaults and replaces invalid
 * URL parameters with canonical values.
 */
export function buildNotificationUrlPatch(
  raw: RawNotificationUrlState,
  state: NotificationFilterState
): Partial<RawNotificationUrlState> {
  const desired: RawNotificationUrlState = {
    recipient: state.recipient,
    ticketCode: state.ticketCode,
    channel: state.channel,
    status: state.status,
    templateCode: state.templateCode,
    page: state.page === 1 ? null : String(state.page),
    size: state.size === DEFAULT_PAGE_SIZE ? null : String(state.size),
    template: state.template,
  };

  const patch: Partial<RawNotificationUrlState> = {};
  for (const key of URL_KEYS) {
    if ((raw[key] ?? null) !== desired[key]) {
      patch[key] = desired[key];
    }
  }
  return patch;
}

/**
 * Serializes active notification log filters and 1-based pagination for the
 * BFF logs route. Never adds sort, dir, or date parameters.
 */
export function buildNotificationLogsQueryString(filters: NotificationFilterState): string {
  const params = new URLSearchParams();
  if (filters.recipient) {
    params.set('recipient', filters.recipient);
  }
  if (filters.ticketCode) {
    params.set('ticketCode', filters.ticketCode);
  }
  if (filters.channel) {
    params.set('channel', filters.channel);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  if (filters.templateCode) {
    params.set('templateCode', filters.templateCode);
  }
  params.set('page', String(filters.page));
  params.set('size', String(filters.size));
  return params.toString();
}

/**
 * Validates and sanitizes tenant notification logs BFF query parameters.
 * Invalid enums and blank text are dropped; sort, dir, and date params are
 * ignored because the backend enforces `sentAt DESC` and has no date filter.
 */
export function parseNotificationLogsFilters(params: URLSearchParams): NotificationLogsQuery {
  const query: NotificationLogsQuery = {};

  const recipient = normalizeOptionalText(params.get('recipient'));
  if (recipient) {
    query.recipient = recipient;
  }

  const ticketCode = normalizeOptionalText(params.get('ticketCode'));
  if (ticketCode) {
    query.ticketCode = ticketCode;
  }

  const channel = parseEnumValue(NOTIFICATION_CHANNELS, params.get('channel'));
  if (channel) {
    query.channel = channel;
  }

  const status = parseEnumValue(NOTIFICATION_DELIVERY_STATUSES, params.get('status'));
  if (status) {
    query.status = status;
  }

  const templateCode = normalizeOptionalText(params.get('templateCode'));
  if (templateCode) {
    query.templateCode = templateCode;
  }

  return query;
}

export function getChannelLabel(channel: NotificationChannel): string {
  return channel === 'PUSH' ? 'Thông báo đẩy' : channel;
}

export function getLogStatusLabel(
  channel: NotificationChannel,
  status: NotificationDeliveryStatus
): string {
  if (status === 'FAILED') {
    return 'Thất bại';
  }
  return channel === 'EMAIL' ? 'Thành công' : 'Đã ghi nhận';
}

export function getPlaceholderChips(code: NotificationTemplateCode): readonly string[] {
  return PLACEHOLDER_CHIPS[code];
}

export function getRecipientHint(code: NotificationTemplateCode): string {
  return RECIPIENT_HINTS[code];
}

export function getTemplateDefaultContent(code: NotificationTemplateCode): TemplateDefaultContent {
  return DEFAULT_TEMPLATE_CONTENT[code];
}

export function supportsSubjectTemplate(code: NotificationTemplateCode): boolean {
  return (SUBJECT_TEMPLATE_CODES as readonly string[]).includes(code);
}

/**
 * Resolves a log row's `templateCode` to the tenant template name, falling back
 * to the built-in default name and finally to the raw code when unknown.
 */
export function resolveTemplateName(
  templateCode: string,
  templates: readonly NotificationTemplateItem[] | undefined
): string {
  const matched = templates?.find((template) => template.templateCode === templateCode);
  if (matched) {
    return matched.templateName;
  }
  const builtIn = NOTIFICATION_TEMPLATE_CODES.find((code) => code === templateCode);
  if (builtIn) {
    return DEFAULT_TEMPLATE_CONTENT[builtIn].templateName;
  }
  return templateCode;
}

/**
 * Formats a backend offset-naive UTC timestamp in the browser local timezone
 * via the TRK-01 parser.
 */
export function formatNotificationTimestamp(
  value: string | null | undefined,
  options?: FormatBackendTimestampOptions
): string {
  if (!value) {
    return '—';
  }
  return formatBackendTimestamp(value, options) ?? '—';
}

const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}|\{\s*([^{}]+?)\s*\}/g;

/**
 * Lists unknown `{{key}}` or `{key}` placeholders in template text. Reminder
 * templates accept the backend's camelCase aliases without warning, and the
 * read-only confirmation template is exempt.
 */
export function findUnknownPlaceholders(
  code: NotificationTemplateCode,
  ...texts: Array<string | null | undefined>
): string[] {
  if (code === 'APT_CONFIRMATION') {
    return [];
  }

  const allowed = new Set<string>(PLACEHOLDER_CHIPS[code]);
  if (code === 'APT_REMINDER_24H' || code === 'APT_REMINDER_1H') {
    for (const alias of REMINDER_PLACEHOLDER_ALIASES) {
      allowed.add(alias);
    }
  }

  const unknown: string[] = [];
  const combined = texts.filter(Boolean).join('\n');
  for (const match of combined.matchAll(PLACEHOLDER_PATTERN)) {
    const key = (match[1] ?? match[2] ?? '').trim();
    if (key && !allowed.has(key) && !unknown.includes(key)) {
      unknown.push(key);
    }
  }
  return unknown;
}

/**
 * Inserts a `{{placeholder}}` token at the provided selection range, falling
 * back to appending at the end when no valid selection is supplied.
 */
export function insertPlaceholder(
  text: string,
  placeholder: string,
  selectionStart?: number,
  selectionEnd?: number
): { value: string; cursor: number } {
  const token = `{{${placeholder}}}`;
  const rawStart = selectionStart ?? text.length;
  const rawEnd = selectionEnd ?? rawStart;
  const start = Math.min(Math.max(0, rawStart), text.length);
  const clampedEnd = Math.min(Math.max(0, rawEnd), text.length);
  const end = clampedEnd < start ? start : clampedEnd;
  const value = `${text.slice(0, start)}${token}${text.slice(end)}`;
  return { value, cursor: start + token.length };
}
