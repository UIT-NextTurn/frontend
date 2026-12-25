import { fireEvent, render, screen } from '@testing-library/react';

import { formatBackendTimestamp } from '@/lib/bff/timestamp';
import type { PaginatedResult } from '@/lib/bff/pagination';

import type { FeedbackItem } from './feedback.schema';
import { FeedbackTable } from './feedback-table';

const baseRow: FeedbackItem = {
  id: 'fb-1',
  ticketId: 'tk-1',
  ticketCode: 'A-001',
  customerName: 'Nguyễn Văn Bình',
  customerPhone: '0901234567',
  serviceId: 'svc-1',
  serviceName: 'Khám tổng quát',
  providerId: 'staff-1',
  providerName: 'Bác sĩ Lan',
  ratingScore: 5,
  criteriaRatings: { 'Thái độ phục vụ': 5, 'Thời gian chờ': 4 },
  comment: '<b>Rất tốt</b> — Thời gian chờ < 5 phút & phí > 100k',
  negativeFlag: false,
  createdAt: '2026-12-05T07:33:16.224845962',
};

const baseResult: PaginatedResult<FeedbackItem> = {
  items: [baseRow],
  page: 1,
  size: 20,
  totalElements: 1,
  totalPages: 1,
  clamped: false,
};

describe('FeedbackTable', () => {
  it('renders a loading status before rows arrive', () => {
    render(
      <FeedbackTable
        data={undefined}
        isLoading
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Đang tải danh sách đánh giá trải nghiệm…'
    );
  });

  it('renders nothing when data is absent and there is no error', () => {
    const { container } = render(
      <FeedbackTable
        data={undefined}
        isLoading={false}
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a Vietnamese error without raw backend error codes', () => {
    render(
      <FeedbackTable
        data={undefined}
        isLoading={false}
        errorMessage="Không thể tải danh sách đánh giá trải nghiệm. Vui lòng thử lại."
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );
    expect(screen.getByTestId('feedback-list-error')).toHaveTextContent(
      'Không thể tải danh sách đánh giá trải nghiệm. Vui lòng thử lại.'
    );
    expect(screen.getByTestId('feedback-list-error').textContent).not.toMatch(/SYS_\d+/);
  });

  it('renders an empty state using the canonical Đánh giá trải nghiệm terminology', () => {
    render(
      <FeedbackTable
        data={{ ...baseResult, items: [], totalElements: 0, totalPages: 0 }}
        isLoading={false}
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );
    expect(screen.getByTestId('feedback-empty-state')).toHaveTextContent(/đánh giá trải nghiệm/i);
    expect(screen.queryByText(/Phản hồi|Review|Rating|Survey/i)).not.toBeInTheDocument();
  });

  it('renders row fields, provider label, verbatim comment text, criteria tags, formatted UTC timestamp, and pagination', () => {
    render(
      <FeedbackTable
        data={baseResult}
        isLoading={false}
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );

    expect(screen.getByRole('columnheader', { name: 'Điểm phục vụ' })).toBeInTheDocument();
    expect(screen.getByText('A-001')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    expect(screen.getByText('0901234567')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByText('5/5')).toBeInTheDocument();

    const badge = screen.getByTestId('feedback-rating-badge');
    expect(badge).toHaveAttribute('data-negative', 'false');

    expect(screen.getByText('Thái độ phục vụ')).toBeInTheDocument();
    expect(screen.getByText('Thời gian chờ')).toBeInTheDocument();
    expect(
      screen.getByText('<b>Rất tốt</b> — Thời gian chờ < 5 phút & phí > 100k')
    ).toBeInTheDocument();
    expect(screen.queryByText('alert(1)')).not.toBeInTheDocument();

    const expectedTime = formatBackendTimestamp('2026-12-05T07:33:16.224845962');
    expect(expectedTime).not.toBeNull();
    expect(screen.getByText(expectedTime ?? '')).toBeInTheDocument();

    expect(screen.getByText(/Hiển thị/)).toBeInTheDocument();

    const feedbackRegion = screen.getByRole('region', {
      name: 'Bảng danh sách đánh giá trải nghiệm',
    });
    expect(feedbackRegion).toHaveAttribute('tabindex', '0');
    expect(feedbackRegion).toHaveClass('focus-visible:outline-nt-focus-ring');
  });

  it('highlights negative rows and handles missing optional fields and timestamps', () => {
    render(
      <FeedbackTable
        data={{
          ...baseResult,
          items: [
            {
              ...baseRow,
              providerName: null,
              criteriaRatings: {},
              comment: null,
              negativeFlag: true,
              ratingScore: 1,
              createdAt: 'not-a-timestamp',
            },
          ],
        }}
        isLoading={false}
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={jest.fn()}
        onSizeChange={jest.fn()}
      />
    );

    const row = screen.getByTestId('feedback-row');
    expect(row).toHaveAttribute('data-negative', 'true');
    expect(screen.getByTestId('feedback-rating-badge')).toHaveAttribute('data-negative', 'true');
    expect(screen.getByTestId('feedback-rating-badge').className).toContain('text-nt-crimson-ink');
    expect(screen.queryByTestId('feedback-criteria-tag')).not.toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(3);
  });

  it('forwards pagination page and size changes as 1-based values', () => {
    const onPageChange = jest.fn();
    const onSizeChange = jest.fn();
    const { rerender } = render(
      <FeedbackTable
        data={{ ...baseResult, totalElements: 60, totalPages: 3 }}
        isLoading={false}
        errorMessage={null}
        page={1}
        size={20}
        onPageChange={onPageChange}
        onSizeChange={onSizeChange}
      />
    );

    screen.getByRole('button', { name: 'Trang tiếp' }).click();
    expect(onPageChange).toHaveBeenCalledWith(2);

    const select = screen.getByLabelText('Số bản ghi mỗi trang');
    fireEvent.change(select, { target: { value: '50' } });
    expect(onSizeChange).toHaveBeenCalledWith(50);

    rerender(
      <FeedbackTable
        data={{ ...baseResult, page: 2, totalElements: 60, totalPages: 3 }}
        isLoading={false}
        errorMessage={null}
        page={2}
        size={50}
        onPageChange={onPageChange}
        onSizeChange={onSizeChange}
      />
    );
    screen.getByRole('button', { name: 'Trang trước' }).click();
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});
