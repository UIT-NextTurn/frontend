import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import type { PublicService } from './discovery.schemas';
import { ServiceDiscoveryList } from './service-discovery-list';

const services: PublicService[] = [
  {
    id: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Tư vấn trực tiếp',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
  },
  {
    id: 'svc-2',
    serviceCode: 'SVC-0002',
    serviceName: 'Khám sức khỏe tổng quát',
    standardDuration: 45,
    price: 500000,
    status: 'ACTIVE',
  },
];

interface RenderListOptions {
  searchParams?: string;
  services?: PublicService[] | undefined;
  isPending?: boolean;
  errorMessage?: string | null;
  onRetry?: () => void;
  onUrlUpdate?: (event: { queryString: string }) => void;
}

function renderList(options: RenderListOptions = {}) {
  return render(
    <NuqsTestingAdapter
      searchParams={options.searchParams ?? ''}
      onUrlUpdate={options.onUrlUpdate}
      hasMemory
    >
      <ServiceDiscoveryList
        tenantSlug="pk-alpha"
        services={options.services ?? services}
        isPending={options.isPending ?? false}
        errorMessage={options.errorMessage ?? null}
        onRetry={options.onRetry ?? jest.fn()}
        onSelectService={undefined}
      />
    </NuqsTestingAdapter>
  );
}

describe('ServiceDiscoveryList', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders a card for every active service', () => {
    renderList();

    expect(screen.getByRole('heading', { name: 'Tư vấn trực tiếp' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Khám sức khỏe tổng quát' })).toBeInTheDocument();
    expect(screen.getByText('2 dịch vụ đang hoạt động')).toBeInTheDocument();
  });

  it('filters services through nuqs keyword state as the user types', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();

    renderList({ onUrlUpdate });

    await user.type(screen.getByRole('searchbox', { name: 'Tìm kiếm dịch vụ' }), 'khám');

    await waitFor(() => {
      expect(screen.queryByText('Tư vấn trực tiếp')).not.toBeInTheDocument();
    });
    expect(screen.getByText('Khám sức khỏe tổng quát')).toBeInTheDocument();
    expect(onUrlUpdate).toHaveBeenCalled();
    expect(onUrlUpdate.mock.calls.at(-1)?.[0].queryString).toContain('q=khám');
  });

  it('applies a keyword already persisted in the URL', () => {
    renderList({ searchParams: '?q=SVC-0001' });

    expect(screen.getByText('Tư vấn trực tiếp')).toBeInTheDocument();
    expect(screen.queryByText('Khám sức khỏe tổng quát')).not.toBeInTheDocument();
  });

  it('renders a Vietnamese empty state and clears the keyword when nothing matches', async () => {
    const user = userEvent.setup();

    renderList({ searchParams: '?q=chụp+x-quang' });

    const emptyStatus = screen.getByRole('status');
    expect(emptyStatus).toHaveTextContent('Không tìm thấy dịch vụ phù hợp');
    expect(emptyStatus).toHaveTextContent('Không có dịch vụ nào khớp với từ khóa "chụp x-quang".');

    await user.click(screen.getByRole('button', { name: 'Xóa từ khóa' }));

    await waitFor(() => {
      expect(screen.getByText('Tư vấn trực tiếp')).toBeInTheDocument();
    });
    expect(screen.getByRole('searchbox', { name: 'Tìm kiếm dịch vụ' })).toHaveValue('');
  });

  it('renders a Vietnamese empty state when the catalog has no active service', () => {
    renderList({ services: [] });

    expect(screen.getByText('Cơ sở chưa có dịch vụ nào đang hoạt động.')).toBeInTheDocument();
    expect(screen.queryByText('Không tìm thấy dịch vụ phù hợp')).not.toBeInTheDocument();
  });

  it('renders a loading state with an accessible status message', () => {
    renderList({ isPending: true, services: undefined });

    expect(screen.getByRole('status')).toHaveTextContent('Đang tải danh sách dịch vụ...');
    expect(screen.queryByText('Dịch vụ')).toBeInTheDocument();
  });

  it('renders an error state and retries on request', async () => {
    const user = userEvent.setup();
    const onRetry = jest.fn();

    renderList({
      errorMessage: 'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.',
      services: undefined,
      onRetry,
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể tải danh sách dịch vụ');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.'
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
