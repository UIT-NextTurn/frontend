import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { FeedbackExperience } from './feedback-experience';

const FORM_PAYLOAD = {
  success: true,
  data: {
    ticketCode: 'A-042',
    serviceName: 'Khám tổng quát',
    providerName: 'Bác sĩ Lan',
    availableCriteriaTags: ['Thái độ phục vụ', 'Thời gian chờ'],
  },
};

const ENDPOINT = '/api/public/pk-alpha/feedback/tok-1';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function renderExperience() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <FeedbackExperience tenantSlug="pk-alpha" token="tok-1" />
    </QueryClientProvider>
  );
}

describe('FeedbackExperience', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates the link and renders the ticket context', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD));

    renderExperience();

    expect(await screen.findByText('A-042')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi đánh giá' })).toBeInTheDocument();

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(ENDPOINT);
    expect(new Headers(init?.headers).get('accept')).toBe('application/json');
  });

  it.each([
    ['FEEDBACK_002', 410, 'Liên kết đánh giá đã hết hạn'],
    ['FEEDBACK_003', 409, 'Bạn đã gửi đánh giá cho lượt phục vụ này'],
    ['FEEDBACK_005', 409, 'Lượt phục vụ chưa hoàn tất'],
  ])('renders a distinct card for %s without raw codes', async (errorCode, status, title) => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: false, errorCode }, status));

    renderExperience();

    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(errorCode))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gửi đánh giá' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('link', { name: 'Đặt lịch hẹn' })).toHaveAttribute(
      'href',
      '/pk-alpha/book'
    );
  });

  it('offers a retry for transient load failures', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD));

    renderExperience();

    expect(await screen.findByText('Chưa thể tải đánh giá')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('A-042')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('requires a star score before submitting, links the error alert, and focuses the first star radio', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD));

    renderExperience();
    await screen.findByText('A-042');

    const radioGroup = screen.getByRole('radiogroup', { name: 'Mức độ hài lòng' });
    expect(radioGroup).toHaveAttribute('aria-required', 'true');
    expect(radioGroup).not.toHaveAttribute('aria-invalid');
    expect(radioGroup).not.toHaveAttribute('aria-describedby');

    await user.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Vui lòng chọn số sao hài lòng trước khi gửi đánh giá.');
    expect(alert.id).toBeTruthy();
    expect(radioGroup).toHaveAttribute('aria-invalid', 'true');
    expect(radioGroup).toHaveAttribute('aria-describedby', alert.id);
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: '1 sao - Rất không hài lòng' })).toHaveFocus();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('submits the rating, tags, and comment once and shows the confirmation', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { id: 'fb-1' } }, 201));

    renderExperience();
    await screen.findByText('A-042');

    await user.click(screen.getByRole('radio', { name: '4 sao - Hài lòng' }));
    await user.click(screen.getByRole('button', { name: 'Thời gian chờ' }));
    fireEvent.change(screen.getByLabelText('Ý kiến đóng góp (không bắt buộc)'), {
      target: { value: 'Dịch vụ tốt' },
    });
    await user.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Cảm ơn bạn đã đánh giá' })
    ).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '4 trên 5 sao' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang dịch vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('link', { name: 'Đặt lịch hẹn mới' })).toHaveAttribute(
      'href',
      '/pk-alpha/book'
    );

    const [url, init] = fetchSpy.mock.calls[1] ?? [];
    expect(url).toBe(ENDPOINT);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      ratingScore: 4,
      criteriaRatings: { 'Thời gian chờ': 4 },
      comment: 'Dịch vụ tốt',
    });

    expect(screen.queryByRole('button', { name: 'Gửi đánh giá' })).not.toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('switches to the already-submitted card when the submission conflicts', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD))
      .mockResolvedValueOnce(jsonResponse({ success: false, errorCode: 'FEEDBACK_003' }, 409));

    renderExperience();
    await screen.findByText('A-042');

    await user.click(screen.getByRole('radio', { name: '5 sao - Rất hài lòng' }));
    await user.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));

    expect(await screen.findByText('Bạn đã gửi đánh giá cho lượt phục vụ này')).toBeInTheDocument();
    expect(screen.queryByText(/FEEDBACK_003/)).not.toBeInTheDocument();
  });

  it('keeps the form open with an inline error for invalid input', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD))
      .mockResolvedValueOnce(jsonResponse({ success: false, errorCode: 'FEEDBACK_004' }, 400));

    renderExperience();
    await screen.findByText('A-042');

    await user.click(screen.getByRole('radio', { name: '3 sao - Bình thường' }));
    await user.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Vui lòng chọn số sao hài lòng từ 1 đến 5 trước khi gửi đánh giá.'
    );
    expect(screen.getByRole('button', { name: 'Gửi đánh giá' })).toBeInTheDocument();
  });

  it('keeps the form open when the network fails during submission', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD))
      .mockRejectedValueOnce(new Error('network down'));

    renderExperience();
    await screen.findByText('A-042');

    await user.click(screen.getByRole('radio', { name: '2 sao - Không hài lòng' }));
    await user.click(screen.getByRole('button', { name: 'Gửi đánh giá' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Nền tảng đang gặp sự cố tạm thời. Vui lòng kiểm tra kết nối và thử lại.'
      );
    });
    expect(screen.getByRole('button', { name: 'Gửi đánh giá' })).toBeInTheDocument();
  });

  it('clips the comment counter at 500 characters', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(FORM_PAYLOAD));
    renderExperience();
    await screen.findByText('A-042');

    fireEvent.change(screen.getByLabelText('Ý kiến đóng góp (không bắt buộc)'), {
      target: { value: 'a'.repeat(600) },
    });

    expect(screen.getByText('500/500 ký tự')).toBeInTheDocument();
  });
});
