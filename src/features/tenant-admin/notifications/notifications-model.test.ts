import {
  DEFAULT_TEMPLATE_CODE,
  NOTIFICATION_BANNER_TEXT,
  READ_ONLY_BADGE_TEXT,
  REMINDER_CONFIRM_DESCRIPTION,
  REMINDER_CONFIRM_TITLE,
  buildNotificationLogsQueryString,
  buildNotificationUrlPatch,
  findUnknownPlaceholders,
  formatNotificationTimestamp,
  getChannelLabel,
  getLogStatusLabel,
  getPlaceholderChips,
  getRecipientHint,
  getTemplateDefaultContent,
  insertPlaceholder,
  isNotificationTemplateCode,
  parseNotificationFilterState,
  parseNotificationLogsFilters,
  resolveTemplateName,
  supportsSubjectTemplate,
  type RawNotificationUrlState,
} from './notifications-model';
import {
  NOTIFICATION_TEMPLATE_CODES,
  notificationTemplateResponseSchema,
} from './notifications.schema';

const EMPTY_RAW: RawNotificationUrlState = {
  recipient: null,
  ticketCode: null,
  channel: null,
  status: null,
  templateCode: null,
  page: null,
  size: null,
  template: null,
};

describe('notification model constants', () => {
  it('uses the exact persistent banner, read-only badge, and reminder dialog copy', () => {
    expect(NOTIFICATION_BANNER_TEXT).toBe(
      'Thông báo đẩy và SMS hiện chỉ ghi nhận nhật ký, chưa gửi thực tế. Email là kênh gửi khả dụng.'
    );
    expect(READ_ONLY_BADGE_TEXT).toBe('Chưa được áp dụng');
    expect(REMINDER_CONFIRM_TITLE).toBe('Quét nhắc lịch hẹn');
    expect(REMINDER_CONFIRM_DESCRIPTION).toBe(
      'Hệ thống sẽ gửi nhắc lịch 24 giờ và 1 giờ cho các lịch hẹn đủ điều kiện.'
    );
    expect(DEFAULT_TEMPLATE_CODE).toBe('APT_CONFIRMATION');
  });
});

describe('notification URL state sanitization', () => {
  it('defaults empty URL state to cleared filters, page 1, and size 20', () => {
    expect(parseNotificationFilterState(EMPTY_RAW)).toEqual({
      recipient: null,
      ticketCode: null,
      channel: null,
      status: null,
      templateCode: null,
      page: 1,
      size: 20,
      template: null,
    });
  });

  it('accepts canonical URL values, trims text, and keeps a non-default template', () => {
    expect(
      parseNotificationFilterState({
        recipient: '  an@example.com  ',
        ticketCode: '  A-001  ',
        channel: 'PUSH',
        status: 'SUCCESS',
        templateCode: ' FEEDBACK_SURVEY ',
        page: '3',
        size: '50',
        template: 'FEEDBACK_SURVEY',
      })
    ).toEqual({
      recipient: 'an@example.com',
      ticketCode: 'A-001',
      channel: 'PUSH',
      status: 'SUCCESS',
      templateCode: 'FEEDBACK_SURVEY',
      page: 3,
      size: 50,
      template: 'FEEDBACK_SURVEY',
    });
  });

  it('sanitizes invalid enum, template, page, and size values to defaults', () => {
    expect(
      parseNotificationFilterState({
        ...EMPTY_RAW,
        channel: 'FAX',
        status: 'PENDING',
        templateCode: '   ',
        page: '0',
        size: '25',
        template: 'UNKNOWN_TEMPLATE',
      })
    ).toMatchObject({
      channel: null,
      status: null,
      templateCode: null,
      page: 1,
      size: 20,
      template: null,
    });

    expect(parseNotificationFilterState({ ...EMPTY_RAW, channel: 'email' }).channel).toBeNull();
    expect(parseNotificationFilterState({ ...EMPTY_RAW, page: '2.9' }).page).toBe(2);
    expect(parseNotificationFilterState({ ...EMPTY_RAW, size: '500' }).size).toBe(100);
    expect(parseNotificationFilterState({ ...EMPTY_RAW, page: 'abc' }).page).toBe(1);
    expect(
      parseNotificationFilterState({ ...EMPTY_RAW, template: 'APT_CONFIRMATION' }).template
    ).toBeNull();
  });

  it('builds a canonical URL patch that clears defaults and invalid values', () => {
    const raw: RawNotificationUrlState = {
      recipient: '  an@example.com ',
      ticketCode: ' ',
      channel: 'EMAIL',
      status: 'FAILED',
      templateCode: ' FEEDBACK_SURVEY ',
      page: '1',
      size: '20',
      template: 'APT_CONFIRMATION',
    };
    const state = parseNotificationFilterState(raw);
    expect(buildNotificationUrlPatch(raw, state)).toEqual({
      recipient: 'an@example.com',
      ticketCode: null,
      templateCode: 'FEEDBACK_SURVEY',
      page: null,
      size: null,
      template: null,
    });
  });

  it('returns an empty patch when URL state is already canonical', () => {
    const raw: RawNotificationUrlState = {
      recipient: 'an@example.com',
      ticketCode: 'A-001',
      channel: 'PUSH',
      status: 'SUCCESS',
      templateCode: 'FEEDBACK_SURVEY',
      page: '2',
      size: '50',
      template: 'FEEDBACK_SURVEY',
    };
    const state = parseNotificationFilterState(raw);
    expect(buildNotificationUrlPatch(raw, state)).toEqual({});
  });
});

describe('notification log query builders', () => {
  it('serializes active filters with 1-based page and size and never adds sort, dir, or dates', () => {
    const state = parseNotificationFilterState({
      recipient: ' an@example.com ',
      ticketCode: 'A-001',
      channel: 'PUSH',
      status: 'SUCCESS',
      templateCode: 'TICKET_CALLED_ALERT',
      page: '2',
      size: '50',
      template: null,
    });
    const query = buildNotificationLogsQueryString(state);
    expect(query).toBe(
      'recipient=an%40example.com&ticketCode=A-001&channel=PUSH&status=SUCCESS&templateCode=TICKET_CALLED_ALERT&page=2&size=50'
    );
    for (const forbidden of ['sort=', 'dir=', 'fromDate=', 'toDate=']) {
      expect(query).not.toContain(forbidden);
    }
    expect(buildNotificationLogsQueryString(parseNotificationFilterState(EMPTY_RAW))).toBe(
      'page=1&size=20'
    );
  });

  it('parses BFF filters, trims text, drops invalid enums, and ignores sort, dir, and date params', () => {
    expect(
      parseNotificationLogsFilters(
        new URLSearchParams(
          'recipient= an@example.com &ticketCode= A-001 &channel=PUSH&status=SUCCESS&templateCode= TICKET_CALLED_ALERT &sort=sentAt,asc&dir=asc&fromDate=2026-12-01&toDate=2026-12-31&page=4&size=100'
        )
      )
    ).toEqual({
      recipient: 'an@example.com',
      ticketCode: 'A-001',
      channel: 'PUSH',
      status: 'SUCCESS',
      templateCode: 'TICKET_CALLED_ALERT',
    });

    expect(
      parseNotificationLogsFilters(
        new URLSearchParams('recipient=%20%20&channel=FAX&status=PENDING&templateCode=')
      )
    ).toEqual({});
    expect(parseNotificationLogsFilters(new URLSearchParams())).toEqual({});
  });
});

describe('notification display helpers', () => {
  it('labels PUSH as Thông báo đẩy and keeps EMAIL/SMS codes', () => {
    expect(getChannelLabel('EMAIL')).toBe('EMAIL');
    expect(getChannelLabel('PUSH')).toBe('Thông báo đẩy');
    expect(getChannelLabel('SMS')).toBe('SMS');
  });

  it('renders Đã ghi nhận for PUSH/SMS successes and Thành công only for EMAIL', () => {
    expect(getLogStatusLabel('EMAIL', 'SUCCESS')).toBe('Thành công');
    expect(getLogStatusLabel('PUSH', 'SUCCESS')).toBe('Đã ghi nhận');
    expect(getLogStatusLabel('SMS', 'SUCCESS')).toBe('Đã ghi nhận');
    expect(getLogStatusLabel('EMAIL', 'FAILED')).toBe('Thất bại');
    expect(getLogStatusLabel('PUSH', 'FAILED')).toBe('Thất bại');
    expect(getLogStatusLabel('SMS', 'FAILED')).toBe('Thất bại');
  });

  it('resolves templateCode to templateName and falls back to defaults or the raw code', () => {
    const templates = [
      notificationTemplateResponseSchema.parse({
        id: 'tpl-1',
        templateCode: 'FEEDBACK_SURVEY',
        templateName: 'Khảo sát tùy chỉnh',
        channel: 'EMAIL',
        bodyTemplate: 'Nội dung',
        isActive: true,
        customized: true,
        updatedAt: null,
      }),
    ];
    expect(resolveTemplateName('FEEDBACK_SURVEY', templates)).toBe('Khảo sát tùy chỉnh');
    expect(resolveTemplateName('APT_REMINDER_24H', templates)).toBe(
      getTemplateDefaultContent('APT_REMINDER_24H').templateName
    );
    expect(resolveTemplateName('CUSTOM_CODE', templates)).toBe('CUSTOM_CODE');
    expect(resolveTemplateName('CUSTOM_CODE', undefined)).toBe('CUSTOM_CODE');
  });

  it('narrows built-in template codes and identifies subject-bearing templates', () => {
    for (const code of NOTIFICATION_TEMPLATE_CODES) {
      expect(isNotificationTemplateCode(code)).toBe(true);
    }
    expect(isNotificationTemplateCode('CUSTOM_CODE')).toBe(false);
    expect(supportsSubjectTemplate('APT_CONFIRMATION')).toBe(false);
    expect(supportsSubjectTemplate('APT_REMINDER_24H')).toBe(true);
    expect(supportsSubjectTemplate('FEEDBACK_SURVEY')).toBe(true);
  });

  it('formats backend UTC timestamps into the requested timezone via TRK-01', () => {
    expect(
      formatNotificationTimestamp('2026-12-05T07:33:16.224845962', {
        locale: 'en-GB',
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      })
    ).toBe('14:33:16');
    expect(formatNotificationTimestamp(null)).toBe('—');
    expect(formatNotificationTimestamp('')).toBe('—');
    expect(formatNotificationTimestamp('not-a-timestamp')).toBe('—');
  });
});

describe('notification template placeholder helpers', () => {
  it('exposes the exact ISS-008 placeholder chip set per template', () => {
    const reminderKeys = [
      'customer_name',
      'tenant_name',
      'appointment_code',
      'service_name',
      'appointment_time',
      'qr_token',
      'milestoneTitle',
      'milestoneIntro',
    ];
    expect(getPlaceholderChips('APT_REMINDER_24H')).toEqual(reminderKeys);
    expect(getPlaceholderChips('APT_REMINDER_1H')).toEqual(reminderKeys);
    expect(getPlaceholderChips('APPROACHING_TURN_ALERT')).toEqual([
      'ticket_code',
      'people_ahead',
      'customer_name',
      'service_name',
    ]);
    expect(getPlaceholderChips('TICKET_CALLED_ALERT')).toEqual([
      'ticket_code',
      'counter_label',
      'counter_staff_name',
      'customer_name',
      'service_name',
    ]);
    expect(getPlaceholderChips('FEEDBACK_SURVEY')).toEqual([
      'customer_name',
      'service_name',
      'ticket_code',
      'tenant_name',
      'feedback_url',
      'feedback_token',
    ]);
    expect(getPlaceholderChips('APT_CONFIRMATION')).toEqual([]);
  });

  it('flags unknown {{key}} and {key} placeholders while accepting reminder camelCase aliases', () => {
    expect(
      findUnknownPlaceholders(
        'TICKET_CALLED_ALERT',
        'Xin chào {{customer_name}} tại {counter_label}: {{unknown_key}} {other_key} {{unknown_key}}'
      )
    ).toEqual(['unknown_key', 'other_key']);

    expect(
      findUnknownPlaceholders(
        'APT_REMINDER_24H',
        '{{customer_name}} {{customerName}} {{qr_token}} {{qrToken}} {{milestoneTitle}}'
      )
    ).toEqual([]);
    expect(findUnknownPlaceholders('APT_REMINDER_24H', '{{weird_key}}')).toEqual(['weird_key']);
    expect(findUnknownPlaceholders('APT_REMINDER_24H', null)).toEqual([]);
    expect(findUnknownPlaceholders('APT_CONFIRMATION', '{{anything}}')).toEqual([]);
  });

  it('inserts placeholder tokens at the cursor and falls back to appending', () => {
    expect(insertPlaceholder('Xin chào  nhé', 'customer_name', 9, 9)).toEqual({
      value: 'Xin chào {{customer_name}} nhé',
      cursor: 26,
    });
    expect(insertPlaceholder('Xin chào', 'ticket_code')).toEqual({
      value: 'Xin chào{{ticket_code}}',
      cursor: 23,
    });
    expect(insertPlaceholder('abcdef', 'x', 4, 2)).toEqual({
      value: 'abcd{{x}}ef',
      cursor: 9,
    });
  });

  it('ships default content and recipient hints for all six templates', () => {
    for (const code of NOTIFICATION_TEMPLATE_CODES) {
      const defaults = getTemplateDefaultContent(code);
      expect(defaults.templateName.length).toBeGreaterThan(0);
      expect(defaults.bodyTemplate.length).toBeGreaterThan(0);
      expect(getRecipientHint(code).length).toBeGreaterThan(0);
    }
    expect(getRecipientHint('APT_REMINDER_24H')).toContain('Đặt cho người khác');
    expect(getRecipientHint('FEEDBACK_SURVEY')).toContain('Đặt cho người khác');
    expect(getRecipientHint('APPROACHING_TURN_ALERT')).toContain('Thông báo đẩy');
    expect(getRecipientHint('TICKET_CALLED_ALERT')).toContain('chưa gửi thực tế');
    expect(getTemplateDefaultContent('APPROACHING_TURN_ALERT').subjectTemplate).toBeNull();
    expect(getTemplateDefaultContent('TICKET_CALLED_ALERT').subjectTemplate).toBeNull();
    expect(getTemplateDefaultContent('FEEDBACK_SURVEY').subjectTemplate).toBeTruthy();
  });
});
