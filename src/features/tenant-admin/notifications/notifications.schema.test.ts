import {
  APPLIED_NOTIFICATION_TEMPLATE_CODES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_DELIVERY_STATUSES,
  NOTIFICATION_DOMAIN_ERROR_MESSAGES,
  NOTIFICATION_TEMPLATE_CODES,
  SUBJECT_TEMPLATE_CODES,
  notificationLogResponseSchema,
  notificationTemplateResponseSchema,
  reminderDispatchSummaryResponseSchema,
  upsertNotificationTemplateSchema,
} from './notifications.schema';

describe('notification schemas', () => {
  it('exposes the six built-in template codes and the five applied templates', () => {
    expect(NOTIFICATION_TEMPLATE_CODES).toEqual([
      'APT_CONFIRMATION',
      'APT_REMINDER_24H',
      'APT_REMINDER_1H',
      'APPROACHING_TURN_ALERT',
      'TICKET_CALLED_ALERT',
      'FEEDBACK_SURVEY',
    ]);
    expect(APPLIED_NOTIFICATION_TEMPLATE_CODES).toEqual([
      'APT_REMINDER_24H',
      'APT_REMINDER_1H',
      'APPROACHING_TURN_ALERT',
      'TICKET_CALLED_ALERT',
      'FEEDBACK_SURVEY',
    ]);
    expect(SUBJECT_TEMPLATE_CODES).toEqual([
      'APT_REMINDER_24H',
      'APT_REMINDER_1H',
      'FEEDBACK_SURVEY',
    ]);
    expect(NOTIFICATION_CHANNELS).toEqual(['EMAIL', 'PUSH', 'SMS']);
    expect(NOTIFICATION_DELIVERY_STATUSES).toEqual(['SUCCESS', 'FAILED']);
  });

  it('parses a NotificationTemplateResponse including synthetic default null fields', () => {
    expect(
      notificationTemplateResponseSchema.parse({
        id: null,
        templateCode: 'APT_REMINDER_24H',
        templateName: 'Nhắc lịch hẹn',
        channel: 'EMAIL',
        subjectTemplate: null,
        bodyTemplate: 'Xin chào {{customer_name}}',
        isActive: true,
        customized: false,
        updatedAt: null,
      })
    ).toEqual({
      id: null,
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch hẹn',
      channel: 'EMAIL',
      subjectTemplate: null,
      bodyTemplate: 'Xin chào {{customer_name}}',
      isActive: true,
      customized: false,
      updatedAt: null,
    });

    const parsed = notificationTemplateResponseSchema.parse({
      id: 'tpl-1',
      templateCode: 'FEEDBACK_SURVEY',
      templateName: 'Khảo sát',
      channel: 'EMAIL',
      bodyTemplate: 'Nội dung',
      isActive: true,
    });
    expect(parsed.subjectTemplate).toBeNull();
    expect(parsed.customized).toBe(false);
    expect(parsed.updatedAt).toBeNull();
    expect(notificationTemplateResponseSchema.safeParse({ templateCode: 'X' }).success).toBe(false);
  });

  it('rejects unknown channels and statuses in templates and logs', () => {
    expect(
      notificationTemplateResponseSchema.safeParse({
        id: 'tpl-1',
        templateCode: 'APT_REMINDER_24H',
        templateName: 'Nhắc lịch hẹn',
        channel: 'FAX',
        bodyTemplate: 'Nội dung',
        isActive: true,
        customized: true,
        updatedAt: null,
      }).success
    ).toBe(false);

    expect(
      notificationLogResponseSchema.safeParse({
        id: 'log-1',
        recipientContact: 'a@example.com',
        channel: 'EMAIL',
        templateCode: 'FEEDBACK_SURVEY',
        status: 'PENDING',
        sentAt: '2026-12-05T04:56:46',
      }).success
    ).toBe(false);
  });

  it('parses a NotificationLogResponse with optional nullable fields', () => {
    expect(
      notificationLogResponseSchema.parse({
        id: 'log-1',
        appointmentId: null,
        appointmentCode: 'APT-001',
        ticketId: 'tk-1',
        ticketCode: 'A-001',
        recipientContact: '0901234567',
        channel: 'PUSH',
        templateCode: 'TICKET_CALLED_ALERT',
        messagePayload: 'Mời quý khách A-001',
        status: 'SUCCESS',
        errorMessage: null,
        sentAt: '2026-12-05T04:56:46',
      })
    ).toMatchObject({
      id: 'log-1',
      appointmentCode: 'APT-001',
      channel: 'PUSH',
      templateCode: 'TICKET_CALLED_ALERT',
      status: 'SUCCESS',
    });

    const minimal = notificationLogResponseSchema.parse({
      id: 'log-2',
      recipientContact: 'a@example.com',
      channel: 'EMAIL',
      templateCode: 'FEEDBACK_SURVEY',
      status: 'FAILED',
    });
    expect(minimal.ticketCode).toBeNull();
    expect(minimal.appointmentCode).toBeNull();
    expect(minimal.messagePayload).toBeNull();
    expect(minimal.errorMessage).toBeNull();
    expect(minimal.sentAt).toBeNull();
  });

  it('parses a ReminderDispatchSummaryResponse and rejects missing counters', () => {
    expect(
      reminderDispatchSummaryResponseSchema.parse({
        reminders24hSent: 3,
        reminders1hSent: 2,
        failedCount: 1,
      })
    ).toEqual({ reminders24hSent: 3, reminders1hSent: 2, failedCount: 1 });
    expect(reminderDispatchSummaryResponseSchema.safeParse({ reminders24hSent: 1 }).success).toBe(
      false
    );
    expect(
      reminderDispatchSummaryResponseSchema.safeParse({
        reminders24hSent: -1,
        reminders1hSent: 0,
        failedCount: 0,
      }).success
    ).toBe(false);
  });

  it('trims and validates the upsert payload, caps lengths, and strips client-supplied channel', () => {
    const parsed = upsertNotificationTemplateSchema.parse({
      templateName: '  Nhắc lịch hẹn  ',
      channel: 'SMS',
      subjectTemplate: '  Tiêu đề  ',
      bodyTemplate: '  Nội dung  ',
      isActive: false,
    });
    expect(parsed).toEqual({
      templateName: 'Nhắc lịch hẹn',
      subjectTemplate: 'Tiêu đề',
      bodyTemplate: 'Nội dung',
    });
    expect('channel' in parsed).toBe(false);
    expect('isActive' in parsed).toBe(false);

    expect(
      upsertNotificationTemplateSchema.safeParse({ templateName: ' ', bodyTemplate: 'x' }).success
    ).toBe(false);
    expect(
      upsertNotificationTemplateSchema.safeParse({ templateName: 'x', bodyTemplate: ' ' }).success
    ).toBe(false);
    expect(
      upsertNotificationTemplateSchema.safeParse({
        templateName: 'x'.repeat(151),
        bodyTemplate: 'Nội dung',
      }).success
    ).toBe(false);
    expect(
      upsertNotificationTemplateSchema.safeParse({
        templateName: 'Tên',
        bodyTemplate: 'Nội dung',
        subjectTemplate: 'y'.repeat(256),
      }).success
    ).toBe(false);
    expect(
      upsertNotificationTemplateSchema.parse({
        templateName: 'Tên',
        bodyTemplate: 'Nội dung',
        subjectTemplate: null,
      }).subjectTemplate
    ).toBeNull();
  });

  it('maps active notification domain codes to Vietnamese copy without raw codes', () => {
    const messages = Object.values(NOTIFICATION_DOMAIN_ERROR_MESSAGES).map((map) => map());
    expect(messages).toHaveLength(2);
    for (const message of messages) {
      expect(message.length).toBeGreaterThan(0);
      expect(message).not.toMatch(/NOTIF_\d+/);
    }
  });
});
