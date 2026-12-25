import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TemplatePane } from './template-pane';
import { READ_ONLY_BADGE_TEXT, getTemplateDefaultContent } from './notifications-model';
import {
  notificationTemplateResponseSchema,
  type NotificationTemplateItem,
} from './notifications.schema';

function buildTemplates(): NotificationTemplateItem[] {
  return [
    notificationTemplateResponseSchema.parse({
      id: null,
      templateCode: 'APT_CONFIRMATION',
      templateName: 'Xác nhận lịch hẹn',
      channel: 'EMAIL',
      subjectTemplate: 'Xác nhận lịch hẹn',
      bodyTemplate: 'Nội dung xác nhận cố định',
      isActive: true,
      customized: false,
      updatedAt: null,
    }),
    notificationTemplateResponseSchema.parse({
      id: 'tpl-24h',
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch hẹn trước 24 giờ',
      channel: 'EMAIL',
      subjectTemplate: 'Nhắc lịch hẹn {{service_name}}',
      bodyTemplate: 'Xin chào {{customer_name}}',
      isActive: true,
      customized: true,
      updatedAt: '2026-12-05T04:56:46',
    }),
    notificationTemplateResponseSchema.parse({
      id: null,
      templateCode: 'APT_REMINDER_1H',
      templateName: 'Nhắc lịch hẹn trước 1 giờ',
      channel: 'EMAIL',
      subjectTemplate: 'Sắp đến giờ hẹn',
      bodyTemplate: 'Xin chào {{customer_name}}',
      isActive: true,
      customized: false,
      updatedAt: null,
    }),
    notificationTemplateResponseSchema.parse({
      id: null,
      templateCode: 'APPROACHING_TURN_ALERT',
      templateName: 'Cảnh báo sắp đến lượt',
      channel: 'PUSH',
      subjectTemplate: null,
      bodyTemplate: 'Phiếu {{ticket_code}} sắp đến lượt',
      isActive: true,
      customized: false,
      updatedAt: null,
    }),
    notificationTemplateResponseSchema.parse({
      id: null,
      templateCode: 'TICKET_CALLED_ALERT',
      templateName: 'Thông báo gọi số',
      channel: 'PUSH',
      subjectTemplate: null,
      bodyTemplate: 'Mời {{customer_name}} đến {{counter_label}}',
      isActive: true,
      customized: false,
      updatedAt: null,
    }),
    notificationTemplateResponseSchema.parse({
      id: null,
      templateCode: 'FEEDBACK_SURVEY',
      templateName: 'Khảo sát đánh giá trải nghiệm',
      channel: 'EMAIL',
      subjectTemplate: 'Đánh giá trải nghiệm',
      bodyTemplate: 'Vui lòng đánh giá tại {{feedback_url}}',
      isActive: true,
      customized: false,
      updatedAt: null,
    }),
  ];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderPane(
  options: {
    selectedCode?:
      | 'APT_CONFIRMATION'
      | 'APT_REMINDER_24H'
      | 'APT_REMINDER_1H'
      | 'APPROACHING_TURN_ALERT'
      | 'TICKET_CALLED_ALERT'
      | 'FEEDBACK_SURVEY';
    templates?: NotificationTemplateItem[] | undefined;
    isLoading?: boolean;
    errorMessage?: string | null;
    onSelectTemplate?: jest.Mock;
    onTemplateSaved?: jest.Mock;
  } = {}
) {
  const templates = 'templates' in options ? options.templates : buildTemplates();
  return render(
    <TemplatePane
      templates={templates}
      isLoading={options.isLoading ?? false}
      errorMessage={options.errorMessage ?? null}
      selectedCode={options.selectedCode ?? 'APT_CONFIRMATION'}
      onSelectTemplate={options.onSelectTemplate ?? jest.fn()}
      onTemplateSaved={options.onTemplateSaved ?? jest.fn()}
    />
  );
}

describe('TemplatePane', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders loading and error states and lists default vs customized templates', () => {
    const { unmount } = renderPane({ templates: undefined, isLoading: true });
    expect(screen.getByText('Đang tải mẫu thông báo…')).toBeInTheDocument();
    unmount();

    const errorRender = renderPane({
      errorMessage: 'Không thể tải mẫu thông báo. Vui lòng thử lại.',
    });
    expect(screen.getByTestId('template-list-error')).toHaveTextContent(
      'Không thể tải mẫu thông báo. Vui lòng thử lại.'
    );
    errorRender.unmount();

    renderPane();
    const list = screen.getByTestId('template-list');
    expect(within(list).getByText('Nhắc lịch hẹn trước 24 giờ')).toBeInTheDocument();
    expect(within(list).getAllByText('APT_REMINDER_24H').length).toBeGreaterThan(0);
    expect(
      within(screen.getByTestId('template-option-APT_REMINDER_24H')).getByText('Tùy chỉnh')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('template-option-APT_REMINDER_1H')).getByText('Mặc định')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('template-option-APT_CONFIRMATION')).getByText(READ_ONLY_BADGE_TEXT)
    ).toBeInTheDocument();
  });

  it('renders APT_CONFIRMATION completely read-only with the Chưa được áp dụng badge', () => {
    renderPane({ selectedCode: 'APT_CONFIRMATION' });

    expect(screen.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'true');
    expect(screen.getAllByText(READ_ONLY_BADGE_TEXT).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Tên mẫu thông báo')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Nội dung')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Kênh gửi')).toHaveValue('EMAIL');
    expect(screen.queryByLabelText('Tiêu đề')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lưu mẫu thông báo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xem nội dung mặc định' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sao chép vào bản nháp' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Chèn \{\{/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('recipient-hint')).toHaveTextContent('Đặt cho người khác');
  });

  it('invokes onSelectTemplate when another template is clicked', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = jest.fn();
    renderPane({ onSelectTemplate });

    await user.click(screen.getByTestId('template-option-FEEDBACK_SURVEY'));
    expect(onSelectTemplate).toHaveBeenCalledWith('FEEDBACK_SURVEY');
  });

  it('edits applied templates, inserts exact placeholder chips, warns on unknown keys, and saves with isActive true', async () => {
    const user = userEvent.setup();
    const onTemplateSaved = jest.fn();
    const updated = notificationTemplateResponseSchema.parse({
      id: 'tpl-24h',
      templateCode: 'APT_REMINDER_24H',
      templateName: 'Nhắc lịch mới',
      channel: 'EMAIL',
      subjectTemplate: 'Tiêu đề mới',
      bodyTemplate: 'Xin chào {{customer_name}} {{qr_token}} {{unknown_key}} {other_key}',
      isActive: true,
      customized: true,
      updatedAt: '2026-12-06T04:56:46',
    });
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: updated }));

    renderPane({ selectedCode: 'APT_REMINDER_24H', onTemplateSaved });

    expect(screen.getByLabelText('Kênh gửi')).toHaveValue('EMAIL');
    expect(screen.getByLabelText('Kênh gửi')).toHaveAttribute('readonly');
    expect(screen.queryByLabelText(/isActive|Kích hoạt/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Nhắc lịch hẹn {{service_name}}');
    expect(screen.getByTestId('recipient-hint')).toHaveTextContent('Đặt cho người khác');

    const expectedChips = [
      'customer_name',
      'tenant_name',
      'appointment_code',
      'service_name',
      'appointment_time',
      'qr_token',
      'milestoneTitle',
      'milestoneIntro',
    ];
    for (const key of expectedChips) {
      expect(screen.getByRole('button', { name: `Chèn {{${key}}}` })).toBeInTheDocument();
    }

    const nameInput = screen.getByLabelText('Tên mẫu thông báo');
    const subjectInput = screen.getByLabelText('Tiêu đề');
    const bodyInput = screen.getByLabelText('Nội dung') as HTMLTextAreaElement;
    await user.clear(nameInput);
    await user.type(nameInput, 'Nhắc lịch mới');
    await user.clear(subjectInput);
    await user.type(subjectInput, 'Tiêu đề mới');
    fireEvent.change(bodyInput, {
      target: { value: 'Xin chào {{unknown_key}} {other_key}' },
    });

    bodyInput.focus();
    bodyInput.setSelectionRange(8, 8);
    await user.click(screen.getByRole('button', { name: 'Chèn {{customer_name}}' }));
    await waitFor(() => {
      expect(bodyInput.value).toBe('Xin chào{{customer_name}} {{unknown_key}} {other_key}');
    });

    await user.click(screen.getByRole('button', { name: 'Chèn {{qr_token}}' }));
    await waitFor(() => {
      expect(bodyInput.value).toContain('{{qr_token}}');
    });

    const warning = screen.getByTestId('unknown-placeholder-warning');
    expect(warning).toHaveTextContent('unknown_key');
    expect(warning).toHaveTextContent('other_key');
    const saveButton = screen.getByRole('button', { name: 'Lưu mẫu thông báo' });
    expect(saveButton).toBeEnabled();

    await user.click(saveButton);

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).toBe('/api/tenant/notifications/templates/APT_REMINDER_24H');
    expect(init?.method).toBe('PUT');
    const payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(payload).toMatchObject({
      templateName: 'Nhắc lịch mới',
      subjectTemplate: 'Tiêu đề mới',
      channel: 'EMAIL',
      isActive: true,
    });
    expect(String(payload.bodyTemplate)).toContain('{{customer_name}}');
    expect(String(payload.bodyTemplate)).toContain('{{qr_token}}');
    expect(String(payload.bodyTemplate)).toContain('{{unknown_key}}');

    await waitFor(() => {
      expect(onTemplateSaved).toHaveBeenCalledWith(updated);
    });
    expect(await screen.findByTestId('template-save-status')).toHaveTextContent(
      'Đã lưu mẫu thông báo.'
    );
  });

  it('hides subjectTemplate on alert templates and submits PUSH channel read-only', async () => {
    const user = userEvent.setup();
    const updated = buildTemplates()[3];
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: updated }));

    renderPane({ selectedCode: 'APPROACHING_TURN_ALERT' });

    expect(screen.getByLabelText('Kênh gửi')).toHaveValue('Thông báo đẩy');
    expect(screen.queryByLabelText('Tiêu đề')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Chèn {{people_ahead}}' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    const payload = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body)) as Record<string, unknown>;
    expect(payload).toMatchObject({
      templateName: 'Cảnh báo sắp đến lượt',
      channel: 'PUSH',
      isActive: true,
    });
    expect(payload.subjectTemplate).toBeUndefined();
  });

  it('shows subjectTemplate for FEEDBACK_SURVEY and TICKET_CALLED_ALERT hides it', () => {
    const surveyRender = renderPane({ selectedCode: 'FEEDBACK_SURVEY' });
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Đánh giá trải nghiệm');
    surveyRender.unmount();

    renderPane({ selectedCode: 'TICKET_CALLED_ALERT' });
    expect(screen.queryByLabelText('Tiêu đề')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Kênh gửi')).toHaveValue('Thông báo đẩy');
  });

  it('previews default content and copies it into the draft without calling the server', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch');
    renderPane({ selectedCode: 'APT_REMINDER_1H' });

    const previewButton = screen.getByRole('button', { name: 'Xem nội dung mặc định' });
    expect(previewButton).toHaveAttribute('aria-expanded', 'false');
    await user.click(previewButton);
    expect(previewButton).toHaveAttribute('aria-expanded', 'true');
    const preview = screen.getByTestId('default-preview');
    const defaults = getTemplateDefaultContent('APT_REMINDER_1H');
    expect(preview).toHaveTextContent(defaults.templateName);
    expect(preview).toHaveTextContent(defaults.subjectTemplate ?? '');
    expect(preview).toHaveTextContent(defaults.bodyTemplate.slice(0, 20));

    await user.click(screen.getByRole('button', { name: 'Sao chép vào bản nháp' }));
    expect(screen.getByLabelText('Tên mẫu thông báo')).toHaveValue(defaults.templateName);
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue(defaults.subjectTemplate ?? '');
    expect(screen.getByLabelText('Nội dung')).toHaveValue(defaults.bodyTemplate);
    expect(screen.getByTestId('template-copy-status')).toHaveTextContent(
      'Đã sao chép nội dung mặc định vào bản nháp.'
    );
    expect(screen.getByTestId('template-copy-status').textContent).not.toMatch(/đặt lại/i);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks empty fields client-side and maps server field errors without leaking codes', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch');
    renderPane({ selectedCode: 'APT_REMINDER_24H' });

    await user.clear(screen.getByLabelText('Tên mẫu thông báo'));
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));
    expect(await screen.findByTestId('template-field-error-templateName')).toHaveTextContent(
      'Tên mẫu thông báo không được để trống.'
    );
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'SYS_002',
          message: 'Dữ liệu gửi lên không hợp lệ.',
          data: {
            templateName: 'Tên mẫu không hợp lệ.',
            subjectTemplate: 'Tiêu đề không hợp lệ.',
            bodyTemplate: 'Nội dung không hợp lệ.',
          },
        },
        400
      )
    );
    await user.type(screen.getByLabelText('Tên mẫu thông báo'), 'Tên hợp lệ');
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));

    expect(await screen.findByTestId('template-field-error-templateName')).toHaveTextContent(
      'Tên mẫu không hợp lệ.'
    );
    expect(screen.getByTestId('template-field-error-subjectTemplate')).toHaveTextContent(
      'Tiêu đề không hợp lệ.'
    );
    expect(screen.getByTestId('template-field-error-bodyTemplate')).toHaveTextContent(
      'Nội dung không hợp lệ.'
    );
    expect(screen.getByTestId('template-save-error')).toBeInTheDocument();
    expect(screen.getByTestId('template-save-error').textContent).not.toMatch(/SYS_\d+/);

    fetchSpy.mockRejectedValueOnce(new Error('network down'));
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));
    expect(await screen.findByTestId('template-save-error')).toHaveTextContent(
      'Không thể lưu mẫu thông báo. Vui lòng thử lại.'
    );
  });

  it('validates field length and body limits and ignores form submits on the read-only template', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch');
    const readOnly = renderPane({ selectedCode: 'APT_CONFIRMATION' });
    fireEvent.submit(screen.getByTestId('template-editor-form'));
    expect(fetchSpy).not.toHaveBeenCalled();
    readOnly.unmount();

    renderPane({ selectedCode: 'APT_REMINDER_24H' });
    fireEvent.change(screen.getByLabelText('Tên mẫu thông báo'), {
      target: { value: 'a'.repeat(151) },
    });
    fireEvent.change(screen.getByLabelText('Tiêu đề'), {
      target: { value: 'b'.repeat(256) },
    });
    fireEvent.change(screen.getByLabelText('Nội dung'), {
      target: { value: '   ' },
    });
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));

    expect(await screen.findByTestId('template-field-error-templateName')).toHaveTextContent(
      '150 ký tự'
    );
    expect(screen.getByTestId('template-field-error-subjectTemplate')).toHaveTextContent(
      '255 ký tự'
    );
    expect(screen.getByTestId('template-field-error-bodyTemplate')).toHaveTextContent(
      'Nội dung không được để trống.'
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('toggles the default preview and copies defaults on an alert template without a subject field', async () => {
    const user = userEvent.setup();
    renderPane({ selectedCode: 'APPROACHING_TURN_ALERT' });

    const previewButton = screen.getByRole('button', { name: 'Xem nội dung mặc định' });
    await user.click(previewButton);
    expect(screen.getByTestId('default-preview')).toHaveTextContent(
      getTemplateDefaultContent('APPROACHING_TURN_ALERT').bodyTemplate.slice(0, 20)
    );
    await user.click(previewButton);
    expect(screen.queryByTestId('default-preview')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sao chép vào bản nháp' }));
    expect(screen.getByLabelText('Tên mẫu thông báo')).toHaveValue(
      getTemplateDefaultContent('APPROACHING_TURN_ALERT').templateName
    );
    expect(screen.getByLabelText('Nội dung')).toHaveValue(
      getTemplateDefaultContent('APPROACHING_TURN_ALERT').bodyTemplate
    );
    expect(screen.queryByLabelText('Tiêu đề')).not.toBeInTheDocument();
  });

  it('prompts before switching templates when dirty, keeps draft on cancel, and switches on confirm', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = jest.fn();
    renderPane({ selectedCode: 'APT_REMINDER_24H', onSelectTemplate });

    // Clean state: beforeunload is not prevented and switching is immediate.
    const cleanUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanUnload);
    expect(cleanUnload.defaultPrevented).toBe(false);

    // Edit body to mark the form dirty.
    const bodyInput = screen.getByLabelText('Nội dung');
    await user.type(bodyInput, ' - bản nháp');

    const dirtyUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyUnload);
    expect(dirtyUnload.defaultPrevented).toBe(true);

    // Clicking the already active template does not open a confirmation dialog.
    await user.click(screen.getByTestId('template-option-APT_REMINDER_24H'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    // Clicking another template intercepts and opens ConfirmDialog.
    await user.click(screen.getByTestId('template-option-APT_REMINDER_1H'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('Bỏ các thay đổi chưa lưu?');
    expect(onSelectTemplate).not.toHaveBeenCalled();

    // Canceling keeps the active template and unsaved edits intact.
    await user.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(bodyInput).toHaveValue('Xin chào {{customer_name}} - bản nháp');
    expect(onSelectTemplate).not.toHaveBeenCalled();

    // Confirming discard invokes onSelectTemplate with the target code.
    await user.click(screen.getByTestId('template-option-APT_REMINDER_1H'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(onSelectTemplate).toHaveBeenCalledWith('APT_REMINDER_1H');
  });

  it('marks the form dirty after clicking Sao chép vào bản nháp until saved or discarded', async () => {
    const user = userEvent.setup();
    const onSelectTemplate = jest.fn();
    const onTemplateSaved = jest.fn();
    const defaults = getTemplateDefaultContent('APT_REMINDER_24H');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: {
          id: 'tpl-24h',
          templateCode: 'APT_REMINDER_24H',
          templateName: defaults.templateName,
          channel: 'EMAIL',
          subjectTemplate: defaults.subjectTemplate ?? '',
          bodyTemplate: defaults.bodyTemplate,
          isActive: true,
          customized: true,
          updatedAt: '2026-12-06T04:56:46',
        },
      })
    );

    renderPane({
      selectedCode: 'APT_REMINDER_24H',
      onSelectTemplate,
      onTemplateSaved,
    });

    await user.click(screen.getByRole('button', { name: 'Sao chép vào bản nháp' }));

    // Switching templates now requires confirmation because copy preserved defaultValues.
    await user.click(screen.getByTestId('template-option-APT_REMINDER_1H'));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(onSelectTemplate).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    // Saving clears the dirty state so switching templates works in one click.
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));
    await waitFor(() => {
      expect(onTemplateSaved).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByTestId('template-option-APT_REMINDER_1H'));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(onSelectTemplate).toHaveBeenCalledWith('APT_REMINDER_1H');
  });
});
