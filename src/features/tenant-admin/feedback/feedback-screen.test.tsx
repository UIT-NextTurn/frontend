import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { FEEDBACK_DATE_RANGE_ERROR_MESSAGE } from './feedback-model';
import { TenantFeedbackScreen } from './feedback-screen';

const servicesPayload = {
  success: true,
  data: {
    items: [
      {
        id: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        standardDuration: 20,
        price: 150000,
        status: 'ACTIVE',
      },
    ],
    page: 1,
    size: 100,
    totalElements: 1,
    totalPages: 1,
    clamped: false,
  },
};

const staffPayload = {
  success: true,
  data: {
    items: [
      {
        id: 'staff-1',
        staffCode: 'STAFF-0001',
        fullName: 'Bác sĩ Lan',
        role: 'SERVICE_POINT',
        status: 'ACTIVE',
      },
    ],
    page: 1,
    size: 100,
    totalElements: 1,
    totalPages: 1,
    clamped: false,
  },
};

const sampleSummary = {
  totalFeedbacks: 9,
  averageRating: 4.4,
  csatPercentage: 77.8,
  negativeCount: 1,
  ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
};

const sampleFeedback = {
  id: 'fb-1',
  ticketId: 'tk-1',
  ticketCode: 'A-001',
  customerName: 'Nguyễn Văn Bình',
  customerPhone: '0901234567',
  serviceId: 'svc-1',
  serviceName: 'Khám tổng quát',
  providerId: 'staff-1',
  providerName: 'Bác sĩ Lan',
  ratingScore: 2,
  criteriaRatings: { 'Thời gian chờ': 2 },
  comment: 'Thời gian chờ < 5 phút, phí > 100k',
  negativeFlag: true,
  createdAt: '2026-12-05T07:33:16.224845962',
};

const sampleList = {
  items: [sampleFeedback],
  page: 1,
  size: 20,
  totalElements: 1,
  totalPages: 1,
  clamped: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FetchScript {
  services?: (url: URL) => Response | Promise<Response>;
  staff?: (url: URL) => Response | Promise<Response>;
  summary?: (url: URL) => Response | Promise<Response>;
  list?: (url: URL) => Response | Promise<Response>;
}

function installFetchMock(script: FetchScript = {}) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const rawUrl = String(input);
    const parsed = new URL(rawUrl, 'http://localhost:3000');

    if (rawUrl.startsWith('/api/tenant/services?')) {
      if (script.services) {
        return script.services(parsed);
      }
      return jsonResponse(servicesPayload);
    }
    if (rawUrl.startsWith('/api/tenant/staff?')) {
      if (script.staff) {
        return script.staff(parsed);
      }
      return jsonResponse(staffPayload);
    }
    if (parsed.pathname === '/api/tenant/feedbacks/summary') {
      if (script.summary) {
        return script.summary(parsed);
      }
      return jsonResponse({ success: true, data: sampleSummary });
    }
    if (parsed.pathname === '/api/tenant/feedbacks') {
      if (script.list) {
        return script.list(parsed);
      }
      return jsonResponse({ success: true, data: sampleList });
    }

    throw new Error(`Unexpected fetch call: ${rawUrl}`);
  });
}

function feedbackCalls(fetchSpy: jest.SpyInstance, pathname: string): URL[] {
  return fetchSpy.mock.calls
    .map(([input]) => new URL(String(input), 'http://localhost:3000'))
    .filter((url) => url.pathname === pathname);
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
        <TenantFeedbackScreen tenantSlug="pk-alpha" />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('TenantFeedbackScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders filters, summary KPIs, table rows, and synchronized filter queries', async () => {
    const fetchSpy = installFetchMock({
      list: (url) =>
        jsonResponse({
          success: true,
          data: {
            items: [sampleFeedback],
            page: Number(url.searchParams.get('page')) || 1,
            size: Number(url.searchParams.get('size')) || 20,
            totalElements: 120,
            totalPages: 2,
            clamped: false,
          },
        }),
    });

    renderScreen({
      searchParams:
        'ratingScore=4&negativeOnly=true&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31&page=2&size=50',
    });

    expect(screen.getByLabelText('Số sao')).toHaveValue('4');
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Điểm phục vụ')).toHaveValue('staff-1');
    expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Đến ngày')).toHaveValue('2026-12-31');

    const toggle = screen.getByRole('button', { name: 'Chỉ xem đánh giá tiêu cực' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle.className).toContain('border-nt-crimson-ink');
    expect(toggle.className).not.toContain('border-nt-crimson-border');

    expect(await screen.findByTestId('feedback-summary-total')).toHaveTextContent('9');
    expect(screen.getByTestId('feedback-summary-average')).toHaveTextContent('4,4/5,0');
    expect(screen.getByTestId('feedback-summary-csat')).toHaveTextContent('77,8%');
    expect(screen.getByTestId('feedback-summary-negative')).toHaveTextContent('1');
    expect(screen.getAllByTestId('rating-distribution-bar')).toHaveLength(5);

    expect(await screen.findByRole('columnheader', { name: 'Điểm phục vụ' })).toBeInTheDocument();
    expect(screen.getByText('A-001')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn Bình')).toBeInTheDocument();
    expect(screen.getByText('0901234567')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByTestId('feedback-rating-badge')).toHaveAttribute('data-negative', 'true');
    expect(screen.getByText('Thời gian chờ')).toBeInTheDocument();
    expect(screen.getByText('Thời gian chờ < 5 phút, phí > 100k')).toBeInTheDocument();

    const summaryUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks/summary').at(-1);
    expect(summaryUrl?.search).toBe(
      '?ratingScore=4&negativeOnly=true&serviceId=svc-1&providerId=staff-1&fromDate=2026-12-01&toDate=2026-12-31'
    );
    expect(summaryUrl?.searchParams.has('page')).toBe(false);
    expect(summaryUrl?.searchParams.has('size')).toBe(false);
    expect(summaryUrl?.searchParams.has('sort')).toBe(false);
    expect(summaryUrl?.searchParams.has('dir')).toBe(false);

    const listUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks').at(-1);
    expect(listUrl?.searchParams.get('page')).toBe('2');
    expect(listUrl?.searchParams.get('size')).toBe('50');
    expect(listUrl?.searchParams.get('ratingScore')).toBe('4');
    expect(listUrl?.searchParams.get('negativeOnly')).toBe('true');
    expect(listUrl?.searchParams.get('providerId')).toBe('staff-1');
    expect(listUrl?.searchParams.has('sort')).toBe(false);
    expect(listUrl?.searchParams.has('dir')).toBe(false);

    expect(document.body.textContent).not.toMatch(/Phản hồi|Review|Rating|Survey/i);
  });

  it('sanitizes invalid URL filter values silently and clears defaults from the URL', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({
      searchParams:
        'ratingScore=6&negativeOnly=false&serviceId=%20svc-1%20&providerId=&page=0&size=25',
      onUrlUpdate,
    });

    expect(await screen.findByTestId('feedback-summary-total')).toHaveTextContent('9');
    expect(screen.getByLabelText('Số sao')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Chỉ xem đánh giá tiêu cực' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Điểm phục vụ')).toHaveValue('');

    const summaryUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks/summary').at(-1);
    expect(summaryUrl?.search).toBe('?serviceId=svc-1');
    const listUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks').at(-1);
    expect(listUrl?.searchParams.get('page')).toBe('1');
    expect(listUrl?.searchParams.get('size')).toBe('20');
    expect(listUrl?.searchParams.get('ratingScore')).toBeNull();
    expect(listUrl?.searchParams.get('negativeOnly')).toBeNull();

    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const finalParams = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(finalParams.get('ratingScore')).toBeNull();
    expect(finalParams.get('negativeOnly')).toBeNull();
    expect(finalParams.get('serviceId')).toBe('svc-1');
    expect(finalParams.get('providerId')).toBeNull();
    expect(finalParams.get('page')).toBeNull();
    expect(finalParams.get('size')).toBeNull();
    expect(finalParams.has('sort')).toBe(false);
    expect(finalParams.has('dir')).toBe(false);
  });

  it('keeps selected fallback options visible when ids are not in the option lists', async () => {
    installFetchMock();

    renderScreen({
      searchParams: 'serviceId=custom-svc&providerId=custom-staff',
    });

    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('custom-svc');
    expect(screen.getByLabelText('Điểm phục vụ')).toHaveValue('custom-staff');
    expect(screen.getByRole('option', { name: 'custom-svc' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'custom-staff' })).toBeInTheDocument();
  });

  it('constrains the star filter to 1..5, toggles negativeOnly=true, and resets page=1 on filter changes', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'page=2&size=50', onUrlUpdate });
    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();

    const ratingOptions = Array.from(
      (screen.getByLabelText('Số sao') as HTMLSelectElement).options
    ).map((option) => option.value);
    expect(ratingOptions).toEqual(['', '1', '2', '3', '4', '5']);

    await user.selectOptions(screen.getByLabelText('Số sao'), '5');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('ratingScore')).toBe('5');
      expect(params.get('page')).toBeNull();
      expect(params.get('size')).toBe('50');
    });

    const toggle = screen.getByRole('button', { name: 'Chỉ xem đánh giá tiêu cực' });
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('negativeOnly')).toBe('true');
      expect(params.get('page')).toBeNull();
    });

    await user.selectOptions(screen.getByLabelText('Điểm phục vụ'), 'staff-1');
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('providerId')).toBe('staff-1');
    });

    await user.selectOptions(screen.getByLabelText('Dịch vụ'), 'svc-1');
    await waitFor(() => {
      const listUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks').at(-1);
      expect(listUrl?.searchParams.get('ratingScore')).toBe('5');
      expect(listUrl?.searchParams.get('negativeOnly')).toBe('true');
      expect(listUrl?.searchParams.get('serviceId')).toBe('svc-1');
      expect(listUrl?.searchParams.get('providerId')).toBe('staff-1');
      expect(listUrl?.searchParams.get('page')).toBe('1');
      expect(listUrl?.searchParams.get('size')).toBe('50');
    });

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => {
      const summaryUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks/summary').at(-1);
      expect(summaryUrl?.searchParams.get('negativeOnly')).toBeNull();
      expect(summaryUrl?.searchParams.get('ratingScore')).toBe('5');
    });
  });

  it('blocks summary and list queries with an inline error for incomplete or inverted date ranges', async () => {
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'fromDate=2026-12-01' });

    const feedbackDateError = screen.getByTestId('feedback-date-error');
    expect(feedbackDateError).toHaveTextContent(FEEDBACK_DATE_RANGE_ERROR_MESSAGE);
    const fromDateInput = screen.getByLabelText('Từ ngày');
    const toDateInput = screen.getByLabelText('Đến ngày');
    expect(fromDateInput).toHaveAttribute('aria-invalid', 'true');
    expect(toDateInput).toHaveAttribute('aria-invalid', 'true');
    expect(fromDateInput).toHaveAttribute('aria-describedby', feedbackDateError.id);
    expect(toDateInput).toHaveAttribute('aria-describedby', feedbackDateError.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(feedbackCalls(fetchSpy, '/api/tenant/feedbacks')).toHaveLength(0);
    expect(feedbackCalls(fetchSpy, '/api/tenant/feedbacks/summary')).toHaveLength(0);

    fireEvent.change(toDateInput, { target: { value: '2026-12-31' } });

    await waitFor(() => {
      expect(screen.queryByTestId('feedback-date-error')).not.toBeInTheDocument();
    });
    expect(fromDateInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(fromDateInput).not.toHaveAttribute('aria-describedby');
    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();
    const listUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks').at(-1);
    expect(listUrl?.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(listUrl?.searchParams.get('toDate')).toBe('2026-12-31');
  });

  it('blocks queries for an inverted range and recovers once the range is ordered', async () => {
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'fromDate=2026-12-31&toDate=2026-12-01' });

    expect(screen.getByTestId('feedback-date-error')).toHaveTextContent(
      FEEDBACK_DATE_RANGE_ERROR_MESSAGE
    );
    expect(feedbackCalls(fetchSpy, '/api/tenant/feedbacks')).toHaveLength(0);
    expect(feedbackCalls(fetchSpy, '/api/tenant/feedbacks/summary')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-01' } });

    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-date-error')).not.toBeInTheDocument();
  });

  it('clamps page to [1, totalPages] after load and replaces the URL page', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      list: () =>
        jsonResponse({
          success: true,
          data: {
            items: [sampleFeedback],
            page: 1,
            size: 20,
            totalElements: 1,
            totalPages: 1,
            clamped: true,
          },
        }),
    });

    renderScreen({ searchParams: 'page=3&size=20', onUrlUpdate });
    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBeNull();
    });

    await waitFor(() => {
      const listUrls = feedbackCalls(fetchSpy, '/api/tenant/feedbacks');
      expect(
        listUrls.some(
          (url) => url.searchParams.get('page') === '1' && url.searchParams.get('size') === '20'
        )
      ).toBe(true);
    });
  });

  it('updates page and size from the pagination footer and clears defaults', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      list: (url) =>
        jsonResponse({
          success: true,
          data: {
            items: [sampleFeedback],
            page: Number(url.searchParams.get('page')) || 1,
            size: Number(url.searchParams.get('size')) || 20,
            totalElements: 60,
            totalPages: 3,
            clamped: false,
          },
        }),
    });

    renderScreen({ onUrlUpdate });
    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();
    await screen.findByRole('columnheader', { name: 'Điểm phục vụ' });

    await user.click(screen.getByRole('button', { name: 'Trang tiếp' }));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBe('2');
    });

    await waitFor(() => {
      const listUrl = feedbackCalls(fetchSpy, '/api/tenant/feedbacks').at(-1);
      expect(listUrl?.searchParams.get('page')).toBe('2');
    });

    await user.click(screen.getByRole('button', { name: 'Trang trước' }));
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBeNull();
    });

    fireEvent.change(screen.getByLabelText('Số bản ghi mỗi trang'), { target: { value: '50' } });
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('size')).toBe('50');
      expect(params.get('page')).toBeNull();
    });

    fireEvent.change(screen.getByLabelText('Số bản ghi mỗi trang'), { target: { value: '20' } });
    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('size')).toBeNull();
    });
  });

  it('clamps page to a non-first last page and replaces the URL page', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock({
      list: (url) =>
        jsonResponse({
          success: true,
          data: {
            items: [sampleFeedback],
            page: Number(url.searchParams.get('page')) || 1,
            size: 20,
            totalElements: 60,
            totalPages: 3,
            clamped: false,
          },
        }),
    });

    renderScreen({ searchParams: 'page=5&size=20', onUrlUpdate });
    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('page')).toBe('3');
    });

    await waitFor(() => {
      const listUrls = feedbackCalls(fetchSpy, '/api/tenant/feedbacks');
      expect(listUrls.some((url) => url.searchParams.get('page') === '3')).toBe(true);
    });
  });

  it('renders clean Vietnamese error states without raw backend codes', async () => {
    installFetchMock({
      summary: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải tổng hợp đánh giá trải nghiệm. Vui lòng thử lại.',
          },
          500
        ),
      list: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_006',
            message: 'Không thể tải danh sách đánh giá trải nghiệm. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen();

    expect(await screen.findByTestId('feedback-summary-error')).toHaveTextContent(
      'Không thể tải tổng hợp đánh giá trải nghiệm. Vui lòng thử lại.'
    );
    expect(await screen.findByTestId('feedback-list-error')).toHaveTextContent(
      'Không thể tải danh sách đánh giá trải nghiệm. Vui lòng thử lại.'
    );
    expect(document.body.textContent).not.toMatch(/SYS_\d+|FEEDBACK_\d+/);
  });

  it('renders an empty state when no feedback matches the active filters', async () => {
    installFetchMock({
      list: () =>
        jsonResponse({
          success: true,
          data: { items: [], page: 1, size: 20, totalElements: 0, totalPages: 0, clamped: false },
        }),
    });

    renderScreen();

    expect(await screen.findByTestId('feedback-empty-state')).toHaveTextContent(
      /đánh giá trải nghiệm/i
    );
  });

  it('scopes provider options to SERVICE_POINT, loads every page, and labels inactive historical records', async () => {
    const fetchSpy = installFetchMock({
      services: (url) => {
        if (url.searchParams.get('page') === '1') {
          return jsonResponse({
            success: true,
            data: {
              items: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 20,
                  price: 150000,
                  status: 'ACTIVE',
                },
              ],
              page: 1,
              size: 100,
              totalElements: 2,
              totalPages: 2,
              clamped: false,
            },
          });
        }
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: 'svc-2',
                serviceCode: 'SVC-002',
                serviceName: 'Khám cũ',
                standardDuration: 20,
                price: 100000,
                status: 'INACTIVE',
              },
            ],
            page: 2,
            size: 100,
            totalElements: 2,
            totalPages: 2,
            clamped: false,
          },
        });
      },
      staff: (url) => {
        if (url.searchParams.get('page') === '1') {
          return jsonResponse({
            success: true,
            data: {
              items: [
                {
                  id: 'staff-1',
                  staffCode: 'STAFF-0001',
                  fullName: 'Bác sĩ Lan',
                  role: 'SERVICE_POINT',
                  status: 'ACTIVE',
                },
              ],
              page: 1,
              size: 100,
              totalElements: 2,
              totalPages: 2,
              clamped: false,
            },
          });
        }
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: 'staff-2',
                staffCode: 'STAFF-0002',
                fullName: 'Bác sĩ Minh',
                role: 'SERVICE_POINT',
                status: 'INACTIVE',
              },
            ],
            page: 2,
            size: 100,
            totalElements: 2,
            totalPages: 2,
            clamped: false,
          },
        });
      },
    });

    renderScreen();

    expect(await screen.findByTestId('feedback-summary-total')).toHaveTextContent('9');
    expect(
      await screen.findByRole('option', { name: 'SVC-002 — Khám cũ (Ngừng hoạt động)' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('option', {
        name: 'STAFF-0002 — Bác sĩ Minh (Ngừng hoạt động)',
      })
    ).toBeInTheDocument();

    const optionCalls = fetchSpy.mock.calls.map(
      ([input]) => new URL(String(input), 'http://localhost:3000')
    );
    const serviceCalls = optionCalls.filter((url) => url.pathname === '/api/tenant/services');
    const staffCalls = optionCalls.filter((url) => url.pathname === '/api/tenant/staff');
    expect(serviceCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(serviceCalls.every((url) => url.searchParams.get('status') === null)).toBe(true);
    expect(staffCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(staffCalls.every((url) => url.searchParams.get('status') === null)).toBe(true);
    expect(staffCalls.every((url) => url.searchParams.get('role') === 'SERVICE_POINT')).toBe(true);
  });

  it('shows non-TenantAdminApiError fallback messages when query errors are unknown', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const rawUrl = String(input);
      if (rawUrl.startsWith('/api/tenant/services?')) {
        return jsonResponse(servicesPayload);
      }
      if (rawUrl.startsWith('/api/tenant/staff?')) {
        return jsonResponse(staffPayload);
      }
      return new Response('not-json', { status: 200 });
    });

    renderScreen();

    expect(await screen.findByTestId('feedback-summary-error')).toBeInTheDocument();
    expect(await screen.findByTestId('feedback-list-error')).toBeInTheDocument();
  });

  it('retries failed summary and list queries via inline QueryErrorBanner buttons', async () => {
    const user = userEvent.setup();
    let summaryAttempts = 0;
    let listAttempts = 0;

    installFetchMock({
      summary: () => {
        summaryAttempts += 1;
        if (summaryAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải tổng hợp đánh giá.' }, 500);
        }
        return jsonResponse({ success: true, data: sampleSummary });
      },
      list: () => {
        listAttempts += 1;
        if (listAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải danh sách đánh giá.' }, 500);
        }
        return jsonResponse({ success: true, data: sampleList });
      },
    });

    renderScreen();

    const summaryError = await screen.findByTestId('feedback-summary-error');
    const listError = await screen.findByTestId('feedback-list-error');

    await user.click(within(summaryError).getByRole('button', { name: 'Thử lại' }));
    await user.click(within(listError).getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByTestId('feedback-summary-total')).toBeInTheDocument();
    expect(screen.queryByTestId('feedback-summary-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('feedback-list-error')).not.toBeInTheDocument();
    expect(summaryAttempts).toBe(2);
    expect(listAttempts).toBe(2);
  });
});
