import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import {
  NOTIFICATION_BANNER_TEXT,
  READ_ONLY_BADGE_TEXT,
  REMINDER_CONFIRM_DESCRIPTION,
  REMINDER_CONFIRM_TITLE,
} from './notifications-model';
import { NotificationsScreen } from './notifications-screen';

const templateFixtures = [
  {
    id: null,
    templateCode: 'APT_CONFIRMATION',
    templateName: 'Xác nhận lịch hẹn',
    channel: 'EMAIL',
    subjectTemplate: 'Xác nhận lịch hẹn',
    bodyTemplate: 'Nội dung xác nhận cố định',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: 'tpl-24h',
    templateCode: 'APT_REMINDER_24H',
    templateName: 'Nhắc lịch hẹn trước 24 giờ',
    channel: 'EMAIL',
    subjectTemplate: 'Nhắc lịch hẹn {{service_name}}',
    bodyTemplate: 'Xin chào {{customer_name}}',
    isActive: true,
    customized: true,
    updatedAt: '2026-12-05T04:56:46',
  },
  {
    id: null,
    templateCode: 'APT_REMINDER_1H',
    templateName: 'Nhắc lịch hẹn trước 1 giờ',
    channel: 'EMAIL',
    subjectTemplate: 'Sắp đến giờ hẹn',
    bodyTemplate: 'Xin chào {{customer_name}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'APPROACHING_TURN_ALERT',
    templateName: 'Cảnh báo sắp đến lượt',
    channel: 'PUSH',
    subjectTemplate: null,
    bodyTemplate: 'Phiếu {{ticket_code}} sắp đến lượt',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'TICKET_CALLED_ALERT',
    templateName: 'Thông báo gọi số',
    channel: 'PUSH',
    subjectTemplate: null,
    bodyTemplate: 'Mời {{customer_name}} đến {{counter_label}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
  {
    id: null,
    templateCode: 'FEEDBACK_SURVEY',
    templateName: 'Khảo sát đánh giá trải nghiệm',
    channel: 'EMAIL',
    subjectTemplate: 'Đánh giá trải nghiệm',
    bodyTemplate: 'Vui lòng đánh giá tại {{feedback_url}}',
    isActive: true,
    customized: false,
    updatedAt: null,
  },
];

const logFixtures = [
  {
    id: 'log-1',
    appointmentId: null,
    appointmentCode: null,
    ticketId: 'tk-1',
    ticketCode: 'A-001',
    recipientContact: '0901234567',
    channel: 'PUSH',
    templateCode: 'TICKET_CALLED_ALERT',
    messagePayload: 'Mời khách A-001',
    status: 'SUCCESS',
    errorMessage: null,
    sentAt: '2026-12-05T04:56:46',
  },
  {
    id: 'log-2',
    appointmentId: 'appt-1',
    appointmentCode: 'APT-001',
    ticketId: null,
    ticketCode: null,
    recipientContact: 'an@example.com',
    channel: 'EMAIL',
    templateCode: 'APT_REMINDER_24H',
    messagePayload: 'Nhắc lịch lúc 14:33',
    status: 'SUCCESS',
    errorMessage: null,
    sentAt: '2026-12-05T05:56:46',
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FetchScript {
  templates?: () => Response | Promise<Response>;
  logs?: (url: URL) => Response | Promise<Response>;
  save?: (url: URL, init?: RequestInit) => Response | Promise<Response>;
  reminders?: (init?: RequestInit) => Response | Promise<Response>;
}

function installFetchMock(script: FetchScript = {}) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
    const rawUrl = String(input);
    const parsed = new URL(rawUrl, 'http://localhost:3000');
    const method = init?.method ?? 'GET';

    if (parsed.pathname === '/api/tenant/notifications/templates' && method === 'GET') {
      if (script.templates) {
        return script.templates();
      }
      return jsonResponse({ success: true, data: templateFixtures });
    }

    if (parsed.pathname.startsWith('/api/tenant/notifications/templates/') && method === 'PUT') {
      if (script.save) {
        return script.save(parsed, init);
      }
      const code = decodeURIComponent(parsed.pathname.split('/').at(-1) ?? '');
      const payload = JSON.parse(String(init?.body)) as {
        templateName: string;
        subjectTemplate?: string | null;
        bodyTemplate: string;
        channel: string;
      };
      return jsonResponse({
        success: true,
        data: {
          id: 'tpl-saved',
          templateCode: code,
          templateName: payload.templateName,
          channel: payload.channel,
          subjectTemplate: payload.subjectTemplate ?? null,
          bodyTemplate: payload.bodyTemplate,
          isActive: true,
          customized: true,
          updatedAt: '2026-12-06T04:56:46',
        },
      });
    }

    if (parsed.pathname === '/api/tenant/notifications/logs') {
      if (script.logs) {
        return script.logs(parsed);
      }
      const page = Number(parsed.searchParams.get('page')) || 1;
      const size = Number(parsed.searchParams.get('size')) || 20;
      return jsonResponse({
        success: true,
        data: {
          items: logFixtures,
          page,
          size,
          totalElements: logFixtures.length,
          totalPages: 1,
          clamped: false,
        },
      });
    }

    if (parsed.pathname === '/api/tenant/notifications/reminders/run' && method === 'POST') {
      if (script.reminders) {
        return script.reminders(init);
      }
      return jsonResponse({
        success: true,
        data: { reminders24hSent: 3, reminders1hSent: 2, failedCount: 1 },
      });
    }

    throw new Error(`Unexpected fetch call: ${method} ${rawUrl}`);
  });
}

function callsFor(
  fetchSpy: jest.SpyInstance,
  pathname: string,
  method?: string
): Array<{ url: URL; init?: RequestInit }> {
  return fetchSpy.mock.calls
    .map(([input, init]) => ({
      url: new URL(String(input), 'http://localhost:3000'),
      init: init as RequestInit | undefined,
    }))
    .filter(
      (call) =>
        call.url.pathname === pathname && (!method || (call.init?.method ?? 'GET') === method)
    );
}

function renderScreen(
  options: {
    searchParams?: string;
    onUrlUpdate?: (event: { searchParams: URLSearchParams; queryString: string }) => void;
  } = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter
        searchParams={options.searchParams}
        onUrlUpdate={options.onUrlUpdate}
        hasMemory
      >
        <NotificationsScreen tenantSlug="pk-alpha" />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('NotificationsScreen', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders the template pane, persistent banner, and logs with truthful status labels and no polling', async () => {
    const fetchSpy = installFetchMock();

    renderScreen();

    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    const list = screen.getByTestId('template-list');
    expect(within(list).getByText('Xác nhận lịch hẹn')).toBeInTheDocument();
    expect(within(list).getByText(READ_ONLY_BADGE_TEXT)).toBeInTheDocument();

    expect(screen.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'true');
    expect(screen.getByTestId('notification-banner')).toHaveTextContent(NOTIFICATION_BANNER_TEXT);

    const rows = await screen.findAllByTestId('notification-log-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Thông báo gọi số')).toBeInTheDocument();
    expect(within(rows[0]).getByText('TICKET_CALLED_ALERT')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Thông báo đẩy')).toBeInTheDocument();
    expect(within(rows[0]).getByTestId('log-status-badge')).toHaveTextContent('Đã ghi nhận');
    expect(within(rows[1]).getByText('Nhắc lịch hẹn trước 24 giờ')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('log-status-badge')).toHaveTextContent('Thành công');
    expect(within(rows[1]).getByText('APT-001')).toBeInTheDocument();

    const logsCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs');
    expect(logsCalls).toHaveLength(1);
    expect(logsCalls[0].url.search).toBe('?page=1&size=20');
    expect(logsCalls[0].url.searchParams.has('sort')).toBe(false);
    expect(logsCalls[0].url.searchParams.has('dir')).toBe(false);
    expect(screen.queryByLabelText('Từ ngày')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Đến ngày')).not.toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(callsFor(fetchSpy, '/api/tenant/notifications/logs')).toHaveLength(1);
  });

  it('reads URL filters and template selection into the toolbar, editor, and list query', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      logs: (url) => {
        const page = Number(url.searchParams.get('page')) || 1;
        const size = Number(url.searchParams.get('size')) || 20;
        return jsonResponse({
          success: true,
          data: {
            items: logFixtures,
            page,
            size,
            totalElements: 120,
            totalPages: 3,
            clamped: false,
          },
        });
      },
    });

    renderScreen({
      searchParams:
        'recipient=an%40example.com&ticketCode=A-001&channel=PUSH&status=SUCCESS&templateCode=FEEDBACK_SURVEY&page=2&size=50&template=FEEDBACK_SURVEY',
      onUrlUpdate,
    });

    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    expect(screen.getByLabelText('Người nhận')).toHaveValue('an@example.com');
    expect(screen.getByLabelText('Mã phiếu')).toHaveValue('A-001');
    expect(screen.getByLabelText('Lọc theo kênh gửi')).toHaveValue('PUSH');
    expect(screen.getByLabelText('Trạng thái')).toHaveValue('SUCCESS');
    expect(screen.getByLabelText('Lọc theo mẫu thông báo')).toHaveValue('FEEDBACK_SURVEY');

    await waitFor(() => {
      expect(screen.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'false');
    });
    expect(screen.getByLabelText('Tiêu đề')).toHaveValue('Đánh giá trải nghiệm');
    expect(screen.getByTestId('template-option-FEEDBACK_SURVEY')).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    await waitFor(() => {
      const logsCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs');
      expect(logsCalls.length).toBeGreaterThan(0);
    });
    const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
    expect(logsUrl?.searchParams.get('recipient')).toBe('an@example.com');
    expect(logsUrl?.searchParams.get('ticketCode')).toBe('A-001');
    expect(logsUrl?.searchParams.get('channel')).toBe('PUSH');
    expect(logsUrl?.searchParams.get('status')).toBe('SUCCESS');
    expect(logsUrl?.searchParams.get('templateCode')).toBe('FEEDBACK_SURVEY');
    expect(logsUrl?.searchParams.get('page')).toBe('2');
    expect(logsUrl?.searchParams.get('size')).toBe('50');
    expect(logsUrl?.searchParams.has('sort')).toBe(false);
    expect(logsUrl?.searchParams.has('dir')).toBe(false);
    expect(logsUrl?.searchParams.has('fromDate')).toBe(false);
    expect(logsUrl?.searchParams.has('toDate')).toBe(false);
  });

  it('sanitizes invalid URL values silently and clears defaults from the URL', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({
      searchParams:
        'recipient=%20%20&channel=FAX&status=PENDING&templateCode=%20&page=0&size=25&template=NOPE',
      onUrlUpdate,
    });

    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    expect(screen.getByLabelText('Người nhận')).toHaveValue('');
    expect(screen.getByLabelText('Lọc theo kênh gửi')).toHaveValue('');
    expect(screen.getByLabelText('Trạng thái')).toHaveValue('');
    expect(screen.getByLabelText('Lọc theo mẫu thông báo')).toHaveValue('');
    expect(screen.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'true');

    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    for (const key of [
      'recipient',
      'channel',
      'status',
      'templateCode',
      'page',
      'size',
      'template',
    ]) {
      expect(params.get(key)).toBeNull();
    }

    const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
    expect(logsUrl?.search).toBe('?page=1&size=20');
  });

  it('resets page=1 on filter changes and debounces recipient and ticketCode by 300 ms', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'page=2&size=50', onUrlUpdate });
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    await screen.findAllByTestId('notification-log-row');

    await user.selectOptions(screen.getByLabelText('Lọc theo kênh gửi'), 'PUSH');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('channel')).toBe('PUSH');
      expect(params.get('page')).toBeNull();
      expect(params.get('size')).toBe('50');
    });

    await user.selectOptions(screen.getByLabelText('Trạng thái'), 'FAILED');
    await user.selectOptions(screen.getByLabelText('Lọc theo mẫu thông báo'), 'FEEDBACK_SURVEY');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('status')).toBe('FAILED');
      expect(params.get('templateCode')).toBe('FEEDBACK_SURVEY');
      expect(params.get('page')).toBeNull();
    });

    const beforeRecipientCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs').length;
    fireEvent.change(screen.getByLabelText('Người nhận'), {
      target: { value: '  an@example.com  ' },
    });
    expect(callsFor(fetchSpy, '/api/tenant/notifications/logs')).toHaveLength(beforeRecipientCalls);

    await waitFor(
      () => {
        const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
        expect(params.get('recipient')).toBe('an@example.com');
        expect(params.get('page')).toBeNull();
      },
      { timeout: 1500 }
    );

    const beforeTicketCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs').length;
    fireEvent.change(screen.getByLabelText('Mã phiếu'), { target: { value: ' A-001 ' } });
    expect(callsFor(fetchSpy, '/api/tenant/notifications/logs')).toHaveLength(beforeTicketCalls);

    await waitFor(
      () => {
        const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
        expect(params.get('ticketCode')).toBe('A-001');
        expect(params.get('recipient')).toBe('an@example.com');
      },
      { timeout: 1500 }
    );

    await waitFor(() => {
      const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
      expect(logsUrl?.searchParams.get('recipient')).toBe('an@example.com');
      expect(logsUrl?.searchParams.get('ticketCode')).toBe('A-001');
      expect(logsUrl?.searchParams.get('channel')).toBe('PUSH');
      expect(logsUrl?.searchParams.get('status')).toBe('FAILED');
      expect(logsUrl?.searchParams.get('templateCode')).toBe('FEEDBACK_SURVEY');
      expect(logsUrl?.searchParams.get('page')).toBe('1');
      expect(logsUrl?.searchParams.get('size')).toBe('50');
    });

    await user.selectOptions(screen.getByLabelText('Lọc theo kênh gửi'), '');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('channel')).toBeNull();
    });
  });

  it('clamps page to [1, totalPages] after load and replaces the URL page', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      logs: (url) => {
        const page = Number(url.searchParams.get('page')) || 1;
        return jsonResponse({
          success: true,
          data: {
            items: logFixtures,
            page,
            size: 20,
            totalElements: 60,
            totalPages: 3,
            clamped: page > 3,
          },
        });
      },
    });

    renderScreen({ searchParams: 'page=5&size=20', onUrlUpdate });
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBe('3');
    });

    await waitFor(() => {
      const logsCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs');
      expect(logsCalls.some((call) => call.url.searchParams.get('page') === '3')).toBe(true);
    });
  });

  it('clamps out-of-range pages back to page=1 and clears the URL page', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      logs: () =>
        jsonResponse({
          success: true,
          data: {
            items: logFixtures,
            page: 1,
            size: 20,
            totalElements: 2,
            totalPages: 1,
            clamped: true,
          },
        }),
    });

    renderScreen({ searchParams: 'page=4', onUrlUpdate });
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBeNull();
    });

    await waitFor(() => {
      const logsCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs');
      expect(
        logsCalls.filter((call) => call.url.searchParams.get('page') === '1').length
      ).toBeGreaterThan(0);
    });
  });

  it('selects a template through URL state and saves an edited template into the list', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({ onUrlUpdate });
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();

    await user.click(screen.getByTestId('template-option-FEEDBACK_SURVEY'));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('template')).toBe('FEEDBACK_SURVEY');
    });

    await waitFor(() => {
      expect(screen.getByTestId('template-editor')).toHaveAttribute('data-readonly', 'false');
    });
    const nameInput = screen.getByLabelText('Tên mẫu thông báo');
    await user.clear(nameInput);
    await user.type(nameInput, 'Khảo sát mới');
    await user.click(screen.getByRole('button', { name: 'Lưu mẫu thông báo' }));

    await waitFor(() => {
      expect(
        callsFor(fetchSpy, '/api/tenant/notifications/templates/FEEDBACK_SURVEY', 'PUT')
      ).toHaveLength(1);
    });
    expect(await screen.findByTestId('template-save-status')).toHaveTextContent(
      'Đã lưu mẫu thông báo.'
    );
    expect(
      within(screen.getByTestId('template-option-FEEDBACK_SURVEY')).getByText('Khảo sát mới')
    ).toBeInTheDocument();
  });

  it('runs the reminder sweep only after confirmation, reports counters, and refetches logs', async () => {
    const user = userEvent.setup();
    const fetchSpy = installFetchMock();

    renderScreen();
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    await screen.findAllByTestId('notification-log-row');
    const initialLogsCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs').length;

    await user.click(screen.getByRole('button', { name: REMINDER_CONFIRM_TITLE }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(REMINDER_CONFIRM_DESCRIPTION)).toBeInTheDocument();
    expect(callsFor(fetchSpy, '/api/tenant/notifications/reminders/run', 'POST')).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(callsFor(fetchSpy, '/api/tenant/notifications/reminders/run', 'POST')).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: REMINDER_CONFIRM_TITLE }));
    const confirmDialog = screen.getByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: REMINDER_CONFIRM_TITLE }));

    await waitFor(() => {
      expect(callsFor(fetchSpy, '/api/tenant/notifications/reminders/run', 'POST')).toHaveLength(1);
    });
    const result = await screen.findByTestId('reminder-result');
    expect(result).toHaveTextContent('24 giờ: 3');
    expect(result).toHaveTextContent('1 giờ: 2');
    expect(result).toHaveTextContent('thất bại: 1');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(callsFor(fetchSpy, '/api/tenant/notifications/logs').length).toBeGreaterThan(
        initialLogsCalls
      );
    });
  });

  it('keeps the reminder dialog open with a clean error when the sweep fails', async () => {
    const user = userEvent.setup();
    installFetchMock({
      reminders: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể quét nhắc lịch hẹn. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen();
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: REMINDER_CONFIRM_TITLE }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: REMINDER_CONFIRM_TITLE }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Không thể quét nhắc lịch hẹn. Vui lòng thử lại.'
    );
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert').textContent).not.toMatch(/SYS_\d+/);
  });

  it('uses the Vietnamese fallback when the reminder sweep rejects without a BFF envelope', async () => {
    const user = userEvent.setup();
    installFetchMock({
      reminders: () => {
        throw new TypeError('Failed to fetch');
      },
    });

    renderScreen();
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: REMINDER_CONFIRM_TITLE }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: REMINDER_CONFIRM_TITLE }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Không thể quét nhắc lịch hẹn. Vui lòng thử lại.'
    );
  });

  it('updates pagination through URL state and clears the default template selection', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    installFetchMock({
      logs: (url) => {
        const page = Number(url.searchParams.get('page')) || 1;
        const size = Number(url.searchParams.get('size')) || 20;
        return jsonResponse({
          success: true,
          data: {
            items: logFixtures,
            page,
            size,
            totalElements: 120,
            totalPages: 3,
            clamped: false,
          },
        });
      },
    });

    renderScreen({
      searchParams: 'page=2&size=50&template=FEEDBACK_SURVEY',
      onUrlUpdate,
    });
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    await screen.findAllByTestId('notification-log-row');

    await user.click(screen.getByRole('button', { name: 'Trang trước' }));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: 'Trang tiếp' }));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBe('2');
    });

    await user.selectOptions(screen.getByLabelText('Số bản ghi mỗi trang'), '100');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('size')).toBe('100');
    });

    await user.selectOptions(screen.getByLabelText('Số bản ghi mỗi trang'), '20');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('size')).toBeNull();
    });

    await user.click(screen.getByTestId('template-option-APT_CONFIRMATION'));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('template')).toBeNull();
    });
  });

  it('refreshes logs only when Làm mới is clicked with zero automatic polling', async () => {
    const user = userEvent.setup();
    const fetchSpy = installFetchMock();

    renderScreen();
    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    await screen.findAllByTestId('notification-log-row');
    const initialCalls = callsFor(fetchSpy, '/api/tenant/notifications/logs').length;

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(callsFor(fetchSpy, '/api/tenant/notifications/logs')).toHaveLength(initialCalls);

    await user.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => {
      expect(callsFor(fetchSpy, '/api/tenant/notifications/logs').length).toBeGreaterThan(
        initialCalls
      );
    });
  });

  it('renders clean Vietnamese error states for templates, logs, and empty results', async () => {
    installFetchMock({
      templates: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải mẫu thông báo. Vui lòng thử lại.',
          },
          500
        ),
      logs: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải nhật ký gửi thông báo. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen();
    expect(await screen.findByTestId('template-list-error')).toHaveTextContent(
      'Không thể tải mẫu thông báo. Vui lòng thử lại.'
    );
    expect(await screen.findByTestId('notification-logs-error')).toHaveTextContent(
      'Không thể tải nhật ký gửi thông báo. Vui lòng thử lại.'
    );
    expect(document.body.textContent).not.toMatch(/SYS_\d+|NOTIF_\d+/);
  });

  it('renders an empty delivery log state when no logs match', async () => {
    installFetchMock({
      logs: () =>
        jsonResponse({
          success: true,
          data: { items: [], page: 1, size: 20, totalElements: 0, totalPages: 0, clamped: false },
        }),
    });
    renderScreen();
    expect(await screen.findByTestId('notification-logs-empty')).toHaveTextContent(
      'Chưa có nhật ký gửi thông báo phù hợp với bộ lọc hiện tại.'
    );
  });

  it('shows fallback messages when a BFF response is not JSON', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const parsed = new URL(String(input), 'http://localhost:3000');
      if (parsed.pathname === '/api/tenant/notifications/templates') {
        return new Response('not-json', { status: 200 });
      }
      return new Response('not-json', { status: 200 });
    });

    renderScreen();
    expect(await screen.findByTestId('template-list-error')).toBeInTheDocument();
    expect(await screen.findByTestId('notification-logs-error')).toBeInTheDocument();
  });

  it('retries failed template and delivery log queries via inline QueryErrorBanner buttons', async () => {
    const user = userEvent.setup();
    let templatesAttempts = 0;
    let logsAttempts = 0;

    installFetchMock({
      templates: () => {
        templatesAttempts += 1;
        if (templatesAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải mẫu thông báo.' }, 500);
        }
        return jsonResponse({ success: true, data: templateFixtures });
      },
      logs: () => {
        logsAttempts += 1;
        if (logsAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải nhật ký gửi.' }, 500);
        }
        return jsonResponse({
          success: true,
          data: {
            items: logFixtures,
            page: 1,
            size: 20,
            totalElements: logFixtures.length,
            totalPages: 1,
            clamped: false,
          },
        });
      },
    });

    renderScreen();

    const templateError = await screen.findByTestId('template-list-error');
    const logsError = await screen.findByTestId('notification-logs-error');

    await user.click(within(templateError).getByRole('button', { name: 'Thử lại' }));
    await user.click(within(logsError).getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    expect(await screen.findAllByTestId('notification-log-row')).toHaveLength(2);
    expect(templatesAttempts).toBe(2);
    expect(logsAttempts).toBe(2);
  });

  it('syncs recipient, ticketCode, and logs query on external URL clearing and replacement without reverting', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter
          searchParams="?recipient=an%40example.com&ticketCode=A-001"
          onUrlUpdate={onUrlUpdate}
          hasMemory
        >
          <NotificationsScreen tenantSlug="pk-alpha" />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    expect(await screen.findByTestId('template-list')).toBeInTheDocument();
    const recipientInput = screen.getByLabelText('Người nhận');
    const ticketCodeInput = screen.getByLabelText('Mã phiếu');
    expect(recipientInput).toHaveValue('an@example.com');
    expect(ticketCodeInput).toHaveValue('A-001');

    await waitFor(() => {
      const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
      expect(logsUrl?.searchParams.get('recipient')).toBe('an@example.com');
      expect(logsUrl?.searchParams.get('ticketCode')).toBe('A-001');
    });

    // External navigation clears both params.
    rerender(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter searchParams="" onUrlUpdate={onUrlUpdate} hasMemory>
          <NotificationsScreen tenantSlug="pk-alpha" />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(recipientInput).toHaveValue('');
      expect(ticketCodeInput).toHaveValue('');
      const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
      expect(logsUrl?.searchParams.get('recipient')).toBeNull();
      expect(logsUrl?.searchParams.get('ticketCode')).toBeNull();
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();

    // External navigation replaces both params with new values.
    rerender(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter
          searchParams="?recipient=binh%40example.com&ticketCode=B-002"
          onUrlUpdate={onUrlUpdate}
          hasMemory
        >
          <NotificationsScreen tenantSlug="pk-alpha" />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(recipientInput).toHaveValue('binh@example.com');
      expect(ticketCodeInput).toHaveValue('B-002');
      const logsUrl = callsFor(fetchSpy, '/api/tenant/notifications/logs').at(-1)?.url;
      expect(logsUrl?.searchParams.get('recipient')).toBe('binh@example.com');
      expect(logsUrl?.searchParams.get('ticketCode')).toBe('B-002');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it('cancels pending recipient and ticketCode debounce timers when external navigation occurs before 300ms', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();
    installFetchMock();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter
          searchParams="?recipient=an%40example.com&ticketCode=A-001"
          onUrlUpdate={onUrlUpdate}
          hasMemory
        >
          <NotificationsScreen tenantSlug="pk-alpha" />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    const recipientInput = screen.getByLabelText('Người nhận');
    const ticketCodeInput = screen.getByLabelText('Mã phiếu');
    expect(recipientInput).toHaveValue('an@example.com');
    expect(ticketCodeInput).toHaveValue('A-001');

    fireEvent.change(recipientInput, { target: { value: 'draft@example.com' } });
    fireEvent.change(ticketCodeInput, { target: { value: 'Z-999' } });
    expect(recipientInput).toHaveValue('draft@example.com');
    expect(ticketCodeInput).toHaveValue('Z-999');

    await act(async () => {
      jest.advanceTimersByTime(150);
    });

    rerender(
      <QueryClientProvider client={queryClient}>
        <NuqsTestingAdapter
          searchParams="?recipient=binh%40example.com&ticketCode=B-002"
          onUrlUpdate={onUrlUpdate}
          hasMemory
        >
          <NotificationsScreen tenantSlug="pk-alpha" />
        </NuqsTestingAdapter>
      </QueryClientProvider>
    );

    expect(recipientInput).toHaveValue('binh@example.com');
    expect(ticketCodeInput).toHaveValue('B-002');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(recipientInput).toHaveValue('binh@example.com');
    expect(ticketCodeInput).toHaveValue('B-002');
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });
});
