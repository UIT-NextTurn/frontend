import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { DeliveryLogsTable } from './delivery-logs-table';
import {
  notificationLogResponseSchema,
  notificationTemplateResponseSchema,
  type NotificationLogItem,
  type NotificationTemplateItem,
} from './notifications.schema';
import type { PaginatedResult } from '@/lib/bff/pagination';

const templates: NotificationTemplateItem[] = [
  notificationTemplateResponseSchema.parse({
    id: 'tpl-survey',
    templateCode: 'FEEDBACK_SURVEY',
    templateName: 'Khảo sát tùy chỉnh',
    channel: 'EMAIL',
    subjectTemplate: 'Đánh giá',
    bodyTemplate: 'Nội dung',
    isActive: true,
    customized: true,
    updatedAt: null,
  }),
];

function buildLog(overrides: Partial<NotificationLogItem> = {}): NotificationLogItem {
  return notificationLogResponseSchema.parse({
    id: 'log-1',
    appointmentId: null,
    appointmentCode: null,
    ticketId: 'tk-1',
    ticketCode: 'A-001',
    recipientContact: 'an@example.com',
    channel: 'EMAIL',
    templateCode: 'FEEDBACK_SURVEY',
    messagePayload: 'Nội dung đã gửi',
    status: 'SUCCESS',
    errorMessage: null,
    sentAt: '2026-12-05T07:33:16.224845962',
    ...overrides,
  });
}

function buildData(
  items: NotificationLogItem[],
  overrides: Partial<PaginatedResult<NotificationLogItem>> = {}
): PaginatedResult<NotificationLogItem> {
  return {
    items,
    page: 1,
    size: 20,
    totalElements: items.length,
    totalPages: 1,
    clamped: false,
    ...overrides,
  };
}

function renderTable(
  options: {
    data?: PaginatedResult<NotificationLogItem> | undefined;
    isLoading?: boolean;
    errorMessage?: string | null;
    page?: number;
    size?: 20 | 50 | 100;
    onPageChange?: jest.Mock;
    onSizeChange?: jest.Mock;
  } = {}
) {
  const data = 'data' in options ? options.data : buildData([buildLog()]);
  return render(
    <DeliveryLogsTable
      data={data}
      templates={templates}
      isLoading={options.isLoading ?? false}
      errorMessage={options.errorMessage ?? null}
      page={options.page ?? 1}
      size={options.size ?? 20}
      onPageChange={options.onPageChange ?? jest.fn()}
      onSizeChange={options.onSizeChange ?? jest.fn()}
    />
  );
}

describe('DeliveryLogsTable', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders loading, error, and empty states', () => {
    const loading = renderTable({ data: undefined, isLoading: true });
    expect(screen.getByText('Đang tải nhật ký gửi thông báo…')).toBeInTheDocument();
    loading.unmount();

    const error = renderTable({ errorMessage: 'Không thể tải nhật ký gửi thông báo.' });
    expect(screen.getByTestId('notification-logs-error')).toHaveTextContent(
      'Không thể tải nhật ký gửi thông báo.'
    );
    error.unmount();

    const empty = renderTable({ data: buildData([], { totalPages: 0 }) });
    expect(screen.getByTestId('notification-logs-empty')).toHaveTextContent(
      'Chưa có nhật ký gửi thông báo phù hợp với bộ lọc hiện tại.'
    );
    empty.unmount();

    const nothing = renderTable({ data: undefined, isLoading: false });
    expect(nothing.container).toBeEmptyDOMElement();
  });

  it('resolves template names, labels channels and statuses truthfully, and shows ticket or appointment codes', () => {
    renderTable({
      data: buildData([
        buildLog({ id: 'log-email', channel: 'EMAIL', status: 'SUCCESS' }),
        buildLog({
          id: 'log-push',
          channel: 'PUSH',
          status: 'SUCCESS',
          ticketCode: null,
          appointmentCode: 'APT-001',
          templateCode: 'TICKET_CALLED_ALERT',
          recipientContact: '0901234567',
        }),
        buildLog({
          id: 'log-sms',
          channel: 'SMS',
          status: 'SUCCESS',
          ticketCode: 'B-002',
          appointmentCode: null,
          templateCode: 'CUSTOM_CODE',
        }),
        buildLog({
          id: 'log-failed',
          channel: 'EMAIL',
          status: 'FAILED',
          ticketCode: null,
          appointmentCode: null,
          errorMessage: 'SMTP timeout',
        }),
      ]),
    });

    const rows = screen.getAllByTestId('notification-log-row');
    expect(rows).toHaveLength(4);

    expect(within(rows[0]).getByText('Khảo sát tùy chỉnh')).toBeInTheDocument();
    expect(within(rows[0]).getByText('FEEDBACK_SURVEY')).toBeInTheDocument();
    expect(within(rows[0]).getByText('EMAIL')).toBeInTheDocument();
    expect(within(rows[0]).getByTestId('log-status-badge')).toHaveTextContent('Thành công');
    expect(within(rows[0]).getByText('A-001')).toBeInTheDocument();
    expect(within(rows[0]).getByText('an@example.com')).toBeInTheDocument();
    expect(within(rows[0]).getByText('—').tagName).toBe('TD');

    expect(within(rows[1]).getByText('Thông báo đẩy')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('log-status-badge')).toHaveTextContent('Đã ghi nhận');
    expect(within(rows[1]).getByTestId('log-status-badge')).not.toHaveTextContent('Thành công');
    expect(within(rows[1]).getByText('APT-001')).toBeInTheDocument();
    expect(within(rows[1]).getByText('0901234567')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Thông báo gọi số')).toBeInTheDocument();

    expect(within(rows[2]).getByText('SMS')).toBeInTheDocument();
    expect(within(rows[2]).getByTestId('log-status-badge')).toHaveTextContent('Đã ghi nhận');
    expect(within(rows[2]).getByText('B-002')).toBeInTheDocument();
    expect(within(rows[2]).getByText('CUSTOM_CODE')).toBeInTheDocument();

    expect(within(rows[3]).getByTestId('log-status-badge')).toHaveTextContent('Thất bại');
    expect(within(rows[3]).queryByText('A-001')).not.toBeInTheDocument();
  });

  it('expands and collapses errorMessage rows', async () => {
    const user = userEvent.setup();
    renderTable({
      data: buildData([
        buildLog({ id: 'log-failed', status: 'FAILED', errorMessage: 'SMTP timeout' }),
        buildLog({ id: 'log-ok' }),
      ]),
    });

    expect(screen.queryByTestId('notification-log-error-row')).not.toBeInTheDocument();
    const rows = screen.getAllByTestId('notification-log-row');
    await user.click(within(rows[0]).getByRole('button', { name: 'Xem lỗi' }));

    expect(screen.getByTestId('notification-log-error-row')).toHaveTextContent('SMTP timeout');
    expect(within(rows[0]).getByRole('button', { name: 'Ẩn lỗi' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    await user.click(within(rows[0]).getByRole('button', { name: 'Ẩn lỗi' }));
    expect(screen.queryByTestId('notification-log-error-row')).not.toBeInTheDocument();
  });

  it('opens the messagePayload detail drawer and closes it', async () => {
    const user = userEvent.setup();
    renderTable();

    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const drawer = screen.getByRole('dialog', { name: 'Chi tiết nhật ký gửi thông báo' });
    expect(within(drawer).getByRole('heading', { name: 'Nội dung đã gửi' })).toBeInTheDocument();
    expect(within(drawer).queryByText(/messagePayload/)).not.toBeInTheDocument();
    expect(within(drawer).getByTestId('log-message-payload')).toHaveTextContent('Nội dung đã gửi');
    expect(within(drawer).getByText('an@example.com')).toBeInTheDocument();

    await user.click(within(drawer).getByRole('button', { name: 'Đóng bảng chi tiết' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Chi tiết nhật ký gửi thông báo' })
      ).not.toBeInTheDocument();
    });
  });

  it('handles rows without messagePayload and forwards pagination callbacks', async () => {
    const user = userEvent.setup();
    const onPageChange = jest.fn();
    const onSizeChange = jest.fn();
    renderTable({
      data: buildData([buildLog({ messagePayload: null })], {
        totalElements: 60,
        totalPages: 3,
      }),
      onPageChange,
      onSizeChange,
    });

    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    expect(screen.getByTestId('log-message-payload')).toHaveTextContent('—');
    await user.click(screen.getByRole('button', { name: 'Đóng bảng chi tiết' }));

    await user.click(screen.getByRole('button', { name: 'Trang tiếp' }));
    expect(onPageChange).toHaveBeenCalledWith(2);

    await user.selectOptions(screen.getByLabelText('Số bản ghi mỗi trang'), '50');
    expect(onSizeChange).toHaveBeenCalledWith(50);
  });

  it('wraps both the delivery logs table and detail drawer payload pre in keyboard-focusable ScrollableRegions', async () => {
    const user = userEvent.setup();
    renderTable();

    const tableRegion = screen.getByRole('region', { name: 'Bảng nhật ký gửi thông báo' });
    expect(tableRegion).toHaveAttribute('tabindex', '0');
    expect(tableRegion).toHaveClass(
      'overflow-x-auto',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-nt-focus-ring'
    );
    expect(
      within(tableRegion).getByRole('table', { name: 'Nhật ký gửi thông báo' })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Chi tiết' }));
    const drawer = screen.getByRole('dialog', { name: 'Chi tiết nhật ký gửi thông báo' });
    const payloadRegion = within(drawer).getByRole('region', { name: 'Nội dung thông báo đã gửi' });
    expect(payloadRegion).toHaveAttribute('tabindex', '0');
    expect(payloadRegion).toHaveClass(
      'overflow-x-auto',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-nt-focus-ring'
    );
    expect(within(payloadRegion).getByTestId('log-message-payload')).toHaveTextContent(
      'Nội dung đã gửi'
    );
  });
});
