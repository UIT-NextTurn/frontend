import {
  DiscoveryApiError,
  fetchBookingPolicy,
  fetchPublicServices,
  resolveDiscoveryErrorMessage,
} from './discovery-api';

const SERVICES_URL = '/api/public/pk-alpha/services';
const POLICY_URL = '/api/public/pk-alpha/calendar-settings';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const activeService = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Tư vấn trực tiếp',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE' as const,
};

const inactiveService = {
  ...activeService,
  id: 'svc-2',
  serviceCode: 'SVC-0002',
  status: 'INACTIVE' as const,
};

const policy = {
  minLeadTimeHours: 2,
  maxAdvanceBookingDays: 30,
  cancellationDeadlineHours: 12,
};

describe('discovery-api', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('fetchPublicServices', () => {
    it('requests the tenant-scoped BFF route and returns ACTIVE services only', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse({ success: true, data: [activeService, inactiveService] })
        );

      await expect(fetchPublicServices('pk-alpha')).resolves.toEqual([activeService]);

      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(SERVICES_URL);
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('accept')).toBe('application/json');
      expect(init?.cache).toBe('no-store');
    });

    it('throws a recovery message when the BFF returns an error envelope', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse(
            { success: false, errorCode: 'SYS_001', message: 'Danh mục tạm thời không khả dụng.' },
            503
          )
        );

      await expect(fetchPublicServices('pk-alpha')).rejects.toThrow(
        'Danh mục tạm thời không khả dụng.'
      );
    });

    it('falls back to a generic message for an error envelope without message text', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ success: false }, 500));

      await expect(fetchPublicServices('pk-alpha')).rejects.toThrow(
        'Không thể tải dữ liệu đặt lịch. Vui lòng thử lại sau.'
      );
    });

    it('rejects a malformed response body', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

      await expect(fetchPublicServices('pk-alpha')).rejects.toThrow(
        'Phản hồi từ hệ thống đặt lịch không hợp lệ. Vui lòng thử lại sau.'
      );
    });

    it('rejects a payload that does not match the service list contract', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: { items: [] } }));

      await expect(fetchPublicServices('pk-alpha')).rejects.toThrow(
        'Dữ liệu danh mục dịch vụ không hợp lệ. Vui lòng thử lại sau.'
      );
    });

    it('throws a connectivity message when fetch rejects', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

      await expect(fetchPublicServices('pk-alpha')).rejects.toThrow(
        'Không thể kết nối đến hệ thống đặt lịch. Vui lòng kiểm tra kết nối và thử lại.'
      );
    });
  });

  describe('fetchBookingPolicy', () => {
    it('requests the tenant-scoped BFF route and returns the parsing policy fields', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: policy }));

      await expect(fetchBookingPolicy('pk-alpha')).resolves.toEqual(policy);

      const [url] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(POLICY_URL);
    });

    it('rejects a payload that does not match the policy contract', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: { minLeadTimeHours: 2 } }));

      await expect(fetchBookingPolicy('pk-alpha')).rejects.toThrow(
        'Dữ liệu chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.'
      );
    });

    it('propagates the BFF error message', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse(
            { success: false, errorCode: 'SYS_001', message: 'Chính sách đang được cập nhật.' },
            503
          )
        );

      await expect(fetchBookingPolicy('pk-alpha')).rejects.toThrow(
        'Chính sách đang được cập nhật.'
      );
    });
  });

  describe('resolveDiscoveryErrorMessage', () => {
    it('uses the message of a DiscoveryApiError', () => {
      expect(resolveDiscoveryErrorMessage(new DiscoveryApiError('Không tải được dữ liệu.'))).toBe(
        'Không tải được dữ liệu.'
      );
    });

    it('falls back for unknown errors', () => {
      expect(resolveDiscoveryErrorMessage(new Error('boom'))).toBe(
        'Không thể tải dữ liệu đặt lịch. Vui lòng thử lại sau.'
      );
      expect(resolveDiscoveryErrorMessage(undefined)).toBe(
        'Không thể tải dữ liệu đặt lịch. Vui lòng thử lại sau.'
      );
    });
  });
});
