import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { copyTextWithFallback } from '@/lib/clipboard';

import { SetupChecklistPane } from './setup-checklist-pane';
import type { SetupReadinessResult } from './use-setup-readiness';

jest.mock('@/lib/clipboard', () => ({
  copyTextWithFallback: jest.fn(),
}));

const mockCopyText = copyTextWithFallback as jest.MockedFunction<typeof copyTextWithFallback>;

function buildCompleteReadiness(): SetupReadinessResult {
  return {
    isLoading: false,
    isError: false,
    completedCount: 4,
    totalSteps: 4,
    isAllComplete: true,
    nextStepId: null,
    steps: [
      {
        id: 'services',
        order: 1,
        title: 'Dịch vụ',
        description: 'Tạo dịch vụ',
        actionLabel: 'Tạo dịch vụ',
        path: 'services',
        completed: true,
      },
      {
        id: 'staff',
        order: 2,
        title: 'Nhân sự',
        description: 'Phân công nhân sự',
        actionLabel: 'Quản lý nhân sự',
        path: 'staff',
        completed: true,
      },
      {
        id: 'schedule',
        order: 3,
        title: 'Lịch ca',
        description: 'Lập lịch ca',
        actionLabel: 'Mở lịch ca',
        path: 'schedule',
        completed: true,
      },
      {
        id: 'reception-points',
        order: 4,
        title: 'Điểm tiếp đón',
        description: 'Tạo điểm tiếp đón',
        actionLabel: 'Tạo điểm tiếp đón',
        path: 'reception-points',
        completed: true,
      },
    ],
  };
}

describe('SetupChecklistPane operational launchpad', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockCopyText.mockReset();
    mockCopyText.mockResolvedValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the operational launchpad when all four setup steps are complete and supports copying links', async () => {
    const user = userEvent.setup();
    render(
      <LiveAnnouncerProvider>
        <SetupChecklistPane tenantSlug="pk-launch-1" readiness={buildCompleteReadiness()} />
      </LiveAnnouncerProvider>
    );

    expect(screen.getByRole('heading', { name: 'Sẵn sàng vận hành' })).toBeInTheDocument();
    expect(
      screen.getByText(/Thiết lập 4\/4 bước hoàn tất\. Mở nhanh các bề mặt vận hành/i)
    ).toBeInTheDocument();

    const counterLink = screen.getByRole('link', { name: 'Mở quầy' });
    expect(counterLink).toHaveAttribute('href', '/pk-launch-1/counter');

    const newTabLinks = screen.getAllByRole('link', { name: 'Mở tab mới' });
    expect(newTabLinks).toHaveLength(2);
    expect(newTabLinks[0]).toHaveAttribute('href', '/pk-launch-1/display');
    expect(newTabLinks[0]).toHaveAttribute('target', '_blank');
    expect(newTabLinks[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(newTabLinks[1]).toHaveAttribute('href', '/pk-launch-1');
    expect(newTabLinks[1]).toHaveAttribute('target', '_blank');
    expect(newTabLinks[1]).toHaveAttribute('rel', 'noopener noreferrer');

    await user.click(screen.getByRole('button', { name: 'Sao chép liên kết Màn hình sảnh' }));

    await waitFor(() => {
      expect(mockCopyText).toHaveBeenCalledWith(`${window.location.origin}/pk-launch-1/display`);
    });
    const launchpad = document.querySelector(
      '[data-operational-launchpad="active"]'
    ) as HTMLElement;
    expect(within(launchpad).getByRole('status')).toHaveTextContent(
      'Đã sao chép liên kết Màn hình sảnh vào bảng nhớ tạm.'
    );
  });

  it('dismisses the launchpad and persists dismissal per Tenant in localStorage', async () => {
    const user = userEvent.setup();
    const readiness = buildCompleteReadiness();

    const { unmount } = render(
      <SetupChecklistPane tenantSlug="pk-dismiss-a" readiness={readiness} />
    );

    expect(screen.getByRole('heading', { name: 'Sẵn sàng vận hành' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ẩn bảng khởi chạy vận hành' }));

    expect(screen.queryByRole('heading', { name: 'Sẵn sàng vận hành' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem('nt_tenant_launchpad_dismissed:pk-dismiss-a')).toBe('true');

    unmount();

    // Remains hidden for the same Tenant after remount.
    const { unmount: unmountSecond } = render(
      <SetupChecklistPane tenantSlug="pk-dismiss-a" readiness={readiness} />
    );
    expect(screen.queryByRole('heading', { name: 'Sẵn sàng vận hành' })).not.toBeInTheDocument();
    unmountSecond();

    // Still visible for a different Tenant.
    render(<SetupChecklistPane tenantSlug="pk-dismiss-b" readiness={readiness} />);
    expect(screen.getByRole('heading', { name: 'Sẵn sàng vận hành' })).toBeInTheDocument();
  });

  it('announces clipboard copy errors and degrades gracefully when localStorage throws', async () => {
    const user = userEvent.setup();
    mockCopyText.mockResolvedValueOnce(false);
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    render(<SetupChecklistPane tenantSlug="pk-storage-err" readiness={buildCompleteReadiness()} />);

    await user.click(
      screen.getByRole('button', { name: 'Sao chép liên kết Trang đặt lịch khách hàng' })
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Không thể sao chép liên kết Trang đặt lịch khách hàng. Vui lòng thử lại.'
      );
    });

    await user.click(screen.getByRole('button', { name: 'Ẩn bảng khởi chạy vận hành' }));
    expect(screen.queryByRole('heading', { name: 'Sẵn sàng vận hành' })).not.toBeInTheDocument();
  });
});
