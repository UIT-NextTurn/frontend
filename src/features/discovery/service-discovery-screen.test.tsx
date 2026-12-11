import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import {
  ServiceDiscoveryScreen,
  type ServiceDiscoveryScreenProps,
} from './service-discovery-screen';

const activeService = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Tư vấn trực tiếp',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE' as const,
};

const inactiveService = {
  id: 'svc-2',
  serviceCode: 'SVC-0002',
  serviceName: 'Dịch vụ đã ngừng',
  standardDuration: 30,
  price: 200000,
  status: 'INACTIVE' as const,
};

const policy = {
  minLeadTimeHours: 2,
  maxAdvanceBookingDays: 30,
  cancellationDeadlineHours: 12,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FetchScenario {
  services?: unknown[];
  servicesStatus?: number;
  servicesPending?: boolean;
  policy?: unknown;
  policyStatus?: number;
}

function mockDiscoveryFetch(scenario: FetchScenario = {}) {
  const servicesBody =
    scenario.services === undefined ? [activeService, inactiveService] : scenario.services;
  const policyBody = scenario.policy === undefined ? policy : scenario.policy;

  return jest.spyOn(global, 'fetch').mockImplementation((input) => {
    const url = String(input);

    if (url.endsWith('/services')) {
      if (scenario.servicesPending) {
        return new Promise<Response>(() => undefined);
      }
      return Promise.resolve(
        jsonResponse({ success: true, data: servicesBody }, scenario.servicesStatus ?? 200)
      );
    }

    if (url.endsWith('/calendar-settings')) {
      return Promise.resolve(
        jsonResponse({ success: true, data: policyBody }, scenario.policyStatus ?? 200)
      );
    }

    return Promise.reject(new Error(`Unexpected discovery request: ${url}`));
  });
}

function renderScreen(overrides: Partial<ServiceDiscoveryScreenProps> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter hasMemory>
        <ServiceDiscoveryScreen
          tenantSlug="pk-alpha"
          tenantName="Phòng khám Alpha"
          {...overrides}
        />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('ServiceDiscoveryScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders the verified tenant name, heading, policy, and active services', async () => {
    mockDiscoveryFetch();

    renderScreen();

    expect(screen.getByText('Phòng khám Alpha')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Chọn dịch vụ đặt hẹn' })
    ).toBeInTheDocument();

    expect(
      await screen.findByText(
        'Đặt trước tối thiểu 2 giờ, tối đa 30 ngày. Hủy hoặc đổi lịch trước 12 giờ.'
      )
    ).toBeInTheDocument();
    expect(await screen.findByText('Tư vấn trực tiếp')).toBeInTheDocument();
    expect(screen.getByText('15 phút')).toBeInTheDocument();
    expect(screen.getByText('150.000 đ')).toBeInTheDocument();
    expect(screen.queryByText('Dịch vụ đã ngừng')).not.toBeInTheDocument();
  });

  it('never renders service point assignments', async () => {
    mockDiscoveryFetch();

    renderScreen();

    await screen.findByText('Tư vấn trực tiếp');

    expect(screen.queryByText(/Điểm phục vụ/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Bác sĩ/)).not.toBeInTheDocument();
  });

  it('links the primary action to the tenant booking route', async () => {
    mockDiscoveryFetch();

    renderScreen();

    const action = await screen.findByRole('link', {
      name: 'Đặt lịch hẹn cho Tư vấn trực tiếp',
    });

    expect(action).toHaveAttribute('href', '/pk-alpha/book?serviceId=svc-1');
    expect(action).toHaveClass('min-h-[48px]');
  });

  it('shows a loading state while the service list is pending', async () => {
    mockDiscoveryFetch({ servicesPending: true });

    renderScreen();

    expect(await screen.findByText('Phòng khám Alpha')).toBeInTheDocument();
    expect(await screen.findByText('Đang tải danh sách dịch vụ...')).toBeInTheDocument();
  });

  it('retries the service list after a load failure', async () => {
    const user = userEvent.setup();
    let servicesCalls = 0;
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/services')) {
        servicesCalls += 1;
        if (servicesCalls === 1) {
          return Promise.resolve(
            jsonResponse(
              {
                success: false,
                errorCode: 'SYS_001',
                message: 'Danh mục tạm thời không khả dụng.',
              },
              503
            )
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: [activeService] }));
      }
      if (url.endsWith('/calendar-settings')) {
        return Promise.resolve(jsonResponse({ success: true, data: policy }));
      }
      return Promise.reject(new Error(`Unexpected discovery request: ${url}`));
    });

    renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent('Danh mục tạm thời không khả dụng.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(screen.getByText('Tư vấn trực tiếp')).toBeInTheDocument();
    });
    expect(servicesCalls).toBe(2);
  });

  it('keeps the service list usable when the policy fails to load', async () => {
    const user = userEvent.setup();
    let policyCalls = 0;
    jest.spyOn(global, 'fetch').mockImplementation((input) => {
      const url = String(input);
      if (url.endsWith('/services')) {
        return Promise.resolve(jsonResponse({ success: true, data: [activeService] }));
      }
      if (url.endsWith('/calendar-settings')) {
        policyCalls += 1;
        if (policyCalls === 1) {
          return Promise.resolve(
            jsonResponse(
              { success: false, errorCode: 'SYS_001', message: 'Chính sách đang được cập nhật.' },
              503
            )
          );
        }
        return Promise.resolve(jsonResponse({ success: true, data: policy }));
      }
      return Promise.reject(new Error(`Unexpected discovery request: ${url}`));
    });

    renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent('Chính sách đang được cập nhật.');
    expect(await screen.findByText('Tư vấn trực tiếp')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tải lại chính sách' }));

    expect(
      await screen.findByText(
        'Đặt trước tối thiểu 2 giờ, tối đa 30 ngày. Hủy hoặc đổi lịch trước 12 giờ.'
      )
    ).toBeInTheDocument();
    expect(policyCalls).toBe(2);
  });

  it('renders the empty catalog state when no active service exists', async () => {
    mockDiscoveryFetch({ services: [] });

    renderScreen();

    expect(
      await screen.findByText('Cơ sở chưa có dịch vụ nào đang hoạt động.')
    ).toBeInTheDocument();
  });

  it('supports a widget-hosted presentation with an injected selection callback', async () => {
    const user = userEvent.setup();
    const onSelectService = jest.fn();
    mockDiscoveryFetch();

    const { container } = renderScreen({
      presentation: 'widget',
      onSelectService,
    });

    expect(container.querySelector('[data-presentation="widget"]')).not.toBeNull();
    expect(screen.getByText('Phòng khám Alpha')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();

    await user.click(
      await screen.findByRole('button', { name: 'Đặt lịch hẹn cho Tư vấn trực tiếp' })
    );

    expect(onSelectService).toHaveBeenCalledWith(activeService);
    expect(screen.queryByRole('link', { name: /Đặt lịch hẹn/ })).not.toBeInTheDocument();
  });

  it('renders the web presentation without widget affordances', async () => {
    mockDiscoveryFetch();

    const { container } = renderScreen();

    expect(container.querySelector('[data-presentation="web"]')).not.toBeNull();
    expect(await screen.findByRole('link', { name: /Đặt lịch hẹn/ })).toBeInTheDocument();
  });
});
