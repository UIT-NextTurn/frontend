import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
  configured: true,
  widgetApiKey: 'nt_pub_alpha_001',
  allowedOrigins: ['https://portal.business.vn', 'https://app.business.vn:8443'],
  hasSecret: true,
  platformOrigin: 'https://booking.nextturn.vn',
  iframeSnippet: SAMPLE_IFRAME_SNIPPET,
};

const UNCONFIGURED_SETUP: TenantWidgetSetupData = {
  tenantSlug: 'pk-beta',
  configured: false,
  widgetApiKey: null,
  allowedOrigins: [],
  hasSecret: false,
  platformOrigin: 'https://booking.nextturn.vn',
  iframeSnippet: SAMPLE_IFRAME_SNIPPET.replace('/pk-alpha/widget', '/pk-beta/widget'),
};

describe('TenantWidgetSetupScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders configured widget credentials, masked secret chip, allowed origins table, iframe snippet, and support callout', () => {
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

    expect(screen.getByText('Khóa bí mật Widget')).toBeInTheDocument();
    expect(screen.getByText('Đã cấp phát - lưu trữ bảo mật phía máy chủ')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /hiện|xem|tiết lộ|reveal/i })
    ).not.toBeInTheDocument();

    const originsTable = screen.getByRole('table', { name: 'Tên miền được phép nhúng' });
    expect(within(originsTable).getByText('https://portal.business.vn')).toBeInTheDocument();
    expect(within(originsTable).getByText('https://app.business.vn:8443')).toBeInTheDocument();

    const snippetRegion = screen.getByTestId('widget-iframe-snippet');
    expect(snippetRegion.textContent).toContain('title="Đặt lịch hẹn trực tuyến"');
    expect(snippetRegion.textContent).toContain(
      'src="https://booking.nextturn.vn/pk-alpha/widget"'
    );
    expect(snippetRegion.textContent).not.toContain('allow-top-navigation');
    expect(screen.getByRole('button', { name: 'Sao chép mã nhúng' })).toBeInTheDocument();

    expect(screen.getByText(/Quản trị viên nền tảng/i)).toBeInTheDocument();

    expect(
      screen.queryByRole('button', { name: /thêm|xóa|xoay|lưu|cập nhật/i })
    ).not.toBeInTheDocument();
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
});
