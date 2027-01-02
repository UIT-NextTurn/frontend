import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { WIDGET_ORIGIN_VALIDATION_MESSAGE } from '@/features/widget/widget-management.schema';
import type { TenantWidgetSetupData } from '@/lib/widget/widget-setup';

import { TenantWidgetSetupScreen } from './tenant-widget-setup-screen';

const SAMPLE_IFRAME_SNIPPET = [
  '<iframe',
  '  id="nextturn-widget"',
  '  title="Đặt lịch hẹn trực tuyến"',
  '  src="https://booking.nextturn.vn/pk-alpha/widget"',
  '  allow="clipboard-write"',
  '  referrerpolicy="strict-origin-when-cross-origin"',
  '  loading="lazy"',
  '  style="width: 100%; min-height: 680px; border: 0;"',
  '></iframe>',
].join('\n');

const CONFIGURED_SETUP: TenantWidgetSetupData = {
  tenantSlug: 'pk-alpha',
  tenantName: 'Phòng khám Alpha',
  configured: true,
  widgetApiKey: 'nt_pub_alpha_001',
  allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
  domains: [
    {
      id: 'dom-1',
      domainName: 'https://portal.business.vn',
      normalizedOrigin: 'https://portal.business.vn',
      createdAt: '2026-12-20T09:00:00',
    },
    {
      id: 'dom-2',
      domainName: 'https://app.business.vn:8443',
      normalizedOrigin: 'https://app.business.vn:8443',
      createdAt: '2026-12-21T09:00:00',
    },
  ],
  hasSecret: true,
  platformOrigin: 'https://booking.nextturn.vn',
  iframeSnippet: SAMPLE_IFRAME_SNIPPET,
};

const UNCONFIGURED_SETUP: TenantWidgetSetupData = {
  tenantSlug: 'pk-beta',
  configured: false,
  widgetApiKey: null,
  allowedOrigins: [],
  domains: [],
  hasSecret: false,
  platformOrigin: 'https://booking.nextturn.vn',
  iframeSnippet: SAMPLE_IFRAME_SNIPPET.replace('/pk-alpha/widget', '/pk-beta/widget'),
};

function buildConfigResponse(overrides: Record<string, unknown> = {}) {
  return {
    success: true,
    data: {
      tenantId: 't-1',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      configured: true,
      widgetApiKey: 'nt_pub_alpha_001',
      hasSecret: true,
      allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
      domains: [
        {
          id: 'dom-1',
          domainName: 'https://portal.business.vn',
          normalizedOrigin: 'https://portal.business.vn',
          createdAt: '2026-12-20T09:00:00',
        },
        {
          id: 'dom-2',
          domainName: 'https://app.business.vn:8443',
          normalizedOrigin: 'https://app.business.vn:8443',
          createdAt: '2026-12-21T09:00:00',
        },
      ],
      ...overrides,
    },
  };
}

describe('TenantWidgetSetupScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders configured widget credentials, Allowed Origin management controls, iframe snippet, and docs', () => {
    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Tích hợp Widget đặt lịch' })
    ).toBeInTheDocument();

    const statusAlert = screen.getByRole('alert');
    expect(statusAlert).toHaveTextContent('Đã kích hoạt bởi hỗ trợ nền tảng');

    expect(screen.getByText('Mã tích hợp Widget')).toBeInTheDocument();
    const apiKeyCode = screen.getByText('nt_pub_alpha_001');
    expect(apiKeyCode).toBeInTheDocument();
    expect(apiKeyCode).toHaveClass('font-mono');

    expect(screen.getByRole('button', { name: 'Sao chép mã' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xoay khóa bí mật Widget' })).toBeInTheDocument();

    expect(screen.getByText('Khóa bí mật Widget')).toBeInTheDocument();
    expect(screen.getByText('Đã cấp phát - lưu trữ bảo mật phía máy chủ')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /hiện|xem|tiết lộ|reveal/i })
    ).not.toBeInTheDocument();

    const originsTable = screen.getByRole('table', { name: 'Tên miền được phép nhúng' });
    expect(within(originsTable).getByText('https://portal.business.vn')).toBeInTheDocument();
    expect(within(originsTable).getByText('https://app.business.vn:8443')).toBeInTheDocument();
    expect(
      within(originsTable).getByRole('button', {
        name: 'Gỡ tên miền https://portal.business.vn',
      })
    ).toBeInTheDocument();

    expect(screen.getByLabelText('Địa chỉ gốc (Origin)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thêm tên miền' })).toBeInTheDocument();

    const snippetRegion = screen.getByTestId('widget-iframe-snippet');
    expect(snippetRegion.textContent).toContain('title="Đặt lịch hẹn trực tuyến"');
    expect(snippetRegion.textContent).toContain(
      'src="https://booking.nextturn.vn/pk-alpha/widget"'
    );
    expect(snippetRegion.textContent).not.toContain('allow-top-navigation');
    expect(screen.getByRole('button', { name: 'Sao chép mã nhúng' })).toBeInTheDocument();

    expect(screen.getByText(/Quản trị viên nền tảng/i)).toBeInTheDocument();
    expect(screen.getByText(/20 giây/i)).toBeInTheDocument();
  });

  it('renders unconfigured status banner and empty origins state when tenant is not configured', () => {
    render(<TenantWidgetSetupScreen setup={UNCONFIGURED_SETUP} />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Tích hợp Widget đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Chưa cấu hình tích hợp nhúng');
    expect(screen.queryByRole('button', { name: 'Sao chép mã' })).not.toBeInTheDocument();
    expect(
      screen.queryByText('Đã cấp phát - lưu trữ bảo mật phía máy chủ')
    ).not.toBeInTheDocument();
    expect(screen.getAllByText('Chưa cấp phát').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Chưa có tên miền nào được cấp phép nhúng.')).toBeInTheDocument();
    expect(screen.queryByTestId('widget-iframe-snippet')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sao chép mã nhúng' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Chưa có mã nhúng khả dụng. Vui lòng liên hệ bộ phận hỗ trợ nền tảng để kích hoạt tích hợp tiện ích.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xoay khóa bí mật Widget' })).toBeEnabled();
  });

  it('copies widgetApiKey and iframe markup via navigator.clipboard and announces status', async () => {
    const user = userEvent.setup();
    const writeTextMock = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    await user.click(screen.getByRole('button', { name: 'Sao chép mã' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('nt_pub_alpha_001');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép mã tích hợp.');

    await user.click(screen.getByRole('button', { name: 'Sao chép mã nhúng' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(SAMPLE_IFRAME_SNIPPET);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép mã nhúng.');
  });

  it('surfaces a Vietnamese error message when clipboard write fails and fallback is unavailable', async () => {
    const user = userEvent.setup();
    const writeTextMock = jest.fn().mockRejectedValue(new Error('Clipboard blocked'));
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: jest.fn().mockReturnValue(false),
    });

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    await user.click(screen.getByRole('button', { name: 'Sao chép mã' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Không thể sao chép tự động. Vui lòng chọn và sao chép thủ công.'
      );
    });
  });

  it('documents the nextturn.widget.v1 postMessage SSO handshake and 8-field HMAC canonical string alongside the embed snippet', () => {
    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    expect(screen.getByTestId('widget-iframe-snippet')).toBeInTheDocument();

    const docs = screen.getByTestId('widget-sso-docs');
    expect(docs).toHaveTextContent('nextturn.widget.v1');
    expect(docs).toHaveTextContent('postMessage');
    expect(docs).toHaveTextContent('NEXTTURN_WIDGET_READY');
    expect(docs).toHaveTextContent('NEXTTURN_WIDGET_SSO_INIT');
    expect(docs).toHaveTextContent('NEXTTURN_WIDGET_AUTH_RESULT');
    expect(docs).toHaveTextContent('NEXTTURN_WIDGET_LOGOUT');
    expect(docs).toHaveTextContent('HMAC-SHA256');
    expect(docs).toHaveTextContent('widgetApiKey');
    expect(docs).toHaveTextContent('externalMemberId');
    expect(docs).toHaveTextContent('originDomain');
    expect(docs).toHaveTextContent('nonce');
    expect(docs).toHaveTextContent('300 giây');
    expect(screen.getByTestId('widget-sso-canonical-string')).toHaveTextContent(
      'widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp|originDomain|nonce'
    );
  });

  it('falls back to document.execCommand copy when navigator.clipboard is unavailable', async () => {
    const user = userEvent.setup();
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
    const execCommandMock = jest.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommandMock,
    });

    try {
      render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

      await user.click(screen.getByRole('button', { name: 'Sao chép mã' }));

      await waitFor(() => {
        expect(execCommandMock).toHaveBeenCalledWith('copy');
      });
      expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép mã tích hợp.');
    } finally {
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      }
    }
  });

  it('validates full-origin input client-side and adds an Allowed Origin through POST /api/tenant/widget/domains', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify(
          buildConfigResponse({
            allowedOrigins: [
              'https://portal.business.vn',
              'https://app.business.vn:8443',
              'https://clinic.vn',
            ],
            domains: [
              ...buildConfigResponse().data.domains,
              {
                id: 'dom-3',
                domainName: 'https://clinic.vn',
                normalizedOrigin: 'https://clinic.vn',
                createdAt: '2026-12-22T09:00:00',
              },
            ],
          })
        ),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    const input = screen.getByLabelText('Địa chỉ gốc (Origin)');
    await user.type(input, 'clinic.vn');
    await user.click(screen.getByRole('button', { name: 'Thêm tên miền' }));

    expect(screen.getByText(WIDGET_ORIGIN_VALIDATION_MESSAGE)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, 'https://clinic.vn/');
    await user.click(screen.getByRole('button', { name: 'Thêm tên miền' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/tenant/widget/domains',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domainName: 'https://clinic.vn' }),
        })
      );
    });

    const originsTable = screen.getByRole('table', { name: 'Tên miền được phép nhúng' });
    await waitFor(() => {
      expect(within(originsTable).getByText('https://clinic.vn')).toBeInTheDocument();
    });
    expect(input).toHaveValue('');
    expect(
      within(originsTable).getByRole('button', { name: 'Gỡ tên miền https://clinic.vn' })
    ).toBeInTheDocument();
  });

  it('surfaces BFF validation errors returned when adding an Allowed Origin', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TENANT_022',
          message: 'Tên miền hoặc địa chỉ gốc này đã tồn tại trong danh sách được phép nhúng.',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    await user.type(screen.getByLabelText('Địa chỉ gốc (Origin)'), 'https://portal.business.vn');
    await user.click(screen.getByRole('button', { name: 'Thêm tên miền' }));

    await waitFor(() => {
      expect(
        screen.getByText(
          'Tên miền hoặc địa chỉ gốc này đã tồn tại trong danh sách được phép nhúng.'
        )
      ).toBeInTheDocument();
    });
  });

  it('removes an Allowed Origin by domain id through DELETE and surfaces errors without hiding the row', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify(
            buildConfigResponse({
              allowedOrigins: ['https://app.business.vn:8443'],
              domains: [buildConfigResponse().data.domains[1]],
            })
          ),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_024',
            message: 'Không tìm thấy tên miền được phép nhúng tương ứng với cơ sở này.',
          }),
          { status: 404, headers: { 'content-type': 'application/json' } }
        )
      );

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    const originsTable = screen.getByRole('table', { name: 'Tên miền được phép nhúng' });
    await user.click(
      within(originsTable).getByRole('button', {
        name: 'Gỡ tên miền https://portal.business.vn',
      })
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith('/api/tenant/widget/domains/dom-1', {
        method: 'DELETE',
      });
    });
    await waitFor(() => {
      expect(
        within(originsTable).queryByText('https://portal.business.vn')
      ).not.toBeInTheDocument();
    });
    expect(within(originsTable).getByText('https://app.business.vn:8443')).toBeInTheDocument();

    await user.click(
      within(originsTable).getByRole('button', {
        name: 'Gỡ tên miền https://app.business.vn:8443',
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText('Không tìm thấy tên miền được phép nhúng tương ứng với cơ sở này.')
      ).toBeInTheDocument();
    });
    expect(within(originsTable).getByText('https://app.business.vn:8443')).toBeInTheDocument();
  });

  it('rotates the Widget Secret Key, shows the returned secret once, copies it, and clears it on dismiss', async () => {
    const user = userEvent.setup();
    const writeTextMock = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-1',
            tenantCode: 'pk-alpha',
            widgetApiKey: 'nt_pub_alpha_001',
            widgetSecretKey: 'nt_sec_rotated_once_0123456789',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);

    expect(screen.queryByText('nt_sec_rotated_once_0123456789')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xoay khóa bí mật Widget' }));

    await waitFor(() => {
      expect(screen.getByTestId('widget-rotated-secret')).toHaveTextContent(
        'nt_sec_rotated_once_0123456789'
      );
    });
    expect(screen.getByTestId('widget-rotated-secret')).toHaveTextContent(
      'nt_sec_rotated_once_0123456789'
    );
    expect(global.fetch).toHaveBeenCalledWith('/api/tenant/widget/rotate-secret', {
      method: 'POST',
    });

    await user.click(screen.getByRole('button', { name: 'Sao chép khóa bí mật' }));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith('nt_sec_rotated_once_0123456789');
    });
    expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép khóa bí mật.');

    await user.click(screen.getByRole('button', { name: 'Đóng và ẩn khóa bí mật' }));

    expect(screen.queryByTestId('widget-rotated-secret')).not.toBeInTheDocument();
    expect(screen.queryByText('nt_sec_rotated_once_0123456789')).not.toBeInTheDocument();
  });

  it('rotates the Widget Secret Key on a previously unconfigured tenant and transitions the UI to configured', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-2',
            tenantCode: 'pk-beta',
            widgetApiKey: 'nt_pub_beta_001',
            widgetSecretKey: 'nt_sec_beta_rotated_once_0123456789',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    render(
      <TenantWidgetSetupScreen
        setup={{
          ...UNCONFIGURED_SETUP,
          widgetApiKey: 'nt_pub_beta_001',
          allowedOrigins: ['https://portal.business.vn'],
          domains: [
            {
              id: 'dom-beta-1',
              domainName: 'https://portal.business.vn',
              normalizedOrigin: 'https://portal.business.vn',
              createdAt: '2026-12-20T09:00:00',
            },
          ],
        }}
      />
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Chưa cấu hình tích hợp nhúng');
    expect(screen.queryByTestId('widget-iframe-snippet')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xoay khóa bí mật Widget' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Đã kích hoạt bởi hỗ trợ nền tảng');
    });
    expect(screen.getByText('Đã cấp phát - lưu trữ bảo mật phía máy chủ')).toBeInTheDocument();
    expect(screen.getByTestId('widget-iframe-snippet')).toBeInTheDocument();
    expect(screen.getByTestId('widget-rotated-secret')).toHaveTextContent(
      'nt_sec_beta_rotated_once_0123456789'
    );
  });

  it('disables removing fallback Allowed Origin rows without a domain id so raw origins are never sent to DELETE', () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    render(
      <TenantWidgetSetupScreen
        setup={{
          ...CONFIGURED_SETUP,
          allowedOrigins: ['https://portal.business.vn'],
          domains: [],
        }}
      />
    );

    const originsTable = screen.getByRole('table', { name: 'Tên miền được phép nhúng' });
    expect(within(originsTable).getByText('https://portal.business.vn')).toBeInTheDocument();
    const removeButton = within(originsTable).getByRole('button', {
      name: 'Gỡ tên miền https://portal.business.vn',
    });
    expect(removeButton).toBeDisabled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('clears a rotated secret when navigating to another tenant setup', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-1',
            tenantCode: 'pk-alpha',
            widgetApiKey: 'nt_pub_alpha_001',
            widgetSecretKey: 'nt_sec_rotated_once_0123456789',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const { rerender } = render(<TenantWidgetSetupScreen setup={CONFIGURED_SETUP} />);
    await user.click(screen.getByRole('button', { name: 'Xoay khóa bí mật Widget' }));
    await waitFor(() => {
      expect(screen.getByTestId('widget-rotated-secret')).toBeInTheDocument();
    });

    rerender(<TenantWidgetSetupScreen setup={UNCONFIGURED_SETUP} />);

    expect(screen.queryByTestId('widget-rotated-secret')).not.toBeInTheDocument();
    expect(screen.queryByText('nt_sec_rotated_once_0123456789')).not.toBeInTheDocument();
  });
});
