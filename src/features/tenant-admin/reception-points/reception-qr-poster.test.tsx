import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type {
  ReceptionPointItem,
  ReceptionQrPayload,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
import { ReceptionQrPoster } from '@/features/tenant-admin/reception-points/reception-qr-poster';

const samplePoint: ReceptionPointItem = {
  id: 'rp-static-1',
  pointCode: 'LOBBY-01',
  pointName: 'Sảnh tiếp đón tầng 1',
  locationLabel: 'Tầng 1 · Khu A',
  serviceId: 'svc-1',
  serviceCode: 'SVC-01',
  serviceName: 'Khám tổng quát',
  qrMode: 'STATIC',
  rotationSeconds: null,
  status: 'ACTIVE',
};

const sampleQr: ReceptionQrPayload = {
  receptionPointId: 'rp-static-1',
  pointCode: 'LOBBY-01',
  pointName: 'Sảnh tiếp đón tầng 1',
  locationLabel: 'Tầng 1 · Khu A',
  tenantCode: 'PK-ALPHA',
  serviceId: 'svc-1',
  serviceCode: 'SVC-01',
  serviceName: 'Khám tổng quát',
  qrMode: 'STATIC',
  qrToken: 'tok-static-1',
  checkInUrl: 'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-static-1',
};

describe('ReceptionQrPoster', () => {
  const originalCreateObjectUrl = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const originalRevokeObjectUrl = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  const originalImage = global.Image;

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    global.Image = originalImage;

    if (originalCreateObjectUrl) {
      Object.defineProperty(URL, 'createObjectURL', originalCreateObjectUrl);
    } else {
      delete (URL as unknown as Record<string, unknown>).createObjectURL;
    }

    if (originalRevokeObjectUrl) {
      Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectUrl);
    } else {
      delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
    }
  });

  it('skips triggerBlobDownload and post-unmount state updates when unmounted while PNG export resolves', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const createObjectUrlSpy = jest.fn().mockReturnValue('blob:svg-temp-url');
    const revokeObjectUrlSpy = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });

    const anchorClickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    let triggerImageLoad: (() => void) | null = null;
    class DeferredMockImage {
      set onload(handler: (() => void) | null) {
        triggerImageLoad = handler;
      }
      onerror: (() => void) | null = null;
      src = '';
    }
    global.Image = DeferredMockImage as unknown as typeof Image;

    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: jest.fn(),
      drawImage: jest.fn(),
    } as unknown as CanvasRenderingContext2D);
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback: BlobCallback) => {
        callback(new Blob(['png-bytes'], { type: 'image/png' }));
      });

    const { unmount } = render(
      <ReceptionQrPoster tenantSlug="pk-alpha" point={samplePoint} qr={sampleQr} />
    );

    await user.click(screen.getByRole('button', { name: 'Tải PNG' }));
    expect(screen.getByRole('button', { name: 'Đang xuất PNG…' })).toBeDisabled();
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(triggerImageLoad).not.toBeNull();

    unmount();

    await act(async () => {
      triggerImageLoad?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:svg-temp-url');
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('skips setExportError and setIsExportingPng when unmounted while PNG export rejects', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const createObjectUrlSpy = jest.fn().mockReturnValue('blob:svg-reject-url');
    const revokeObjectUrlSpy = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });

    const anchorClickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    let triggerImageError: (() => void) | null = null;
    class DeferredMockImage {
      onload: (() => void) | null = null;
      set onerror(handler: (() => void) | null) {
        triggerImageError = handler;
      }
      src = '';
    }
    global.Image = DeferredMockImage as unknown as typeof Image;

    const { unmount } = render(
      <ReceptionQrPoster tenantSlug="pk-alpha" point={samplePoint} qr={sampleQr} />
    );

    await user.click(screen.getByRole('button', { name: 'Tải PNG' }));
    expect(triggerImageError).not.toBeNull();

    unmount();

    await act(async () => {
      triggerImageError?.();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:svg-reject-url');
    expect(anchorClickSpy).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it('still revokes the downloaded Blob URL after 1000ms when unmounted early', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const createObjectUrlSpy = jest.fn().mockReturnValue('blob:svg-download-url');
    const revokeObjectUrlSpy = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectUrlSpy,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectUrlSpy,
    });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { unmount } = render(
      <ReceptionQrPoster tenantSlug="pk-alpha" point={samplePoint} qr={sampleQr} />
    );

    await user.click(screen.getByRole('button', { name: 'Tải SVG' }));
    unmount();

    expect(revokeObjectUrlSpy).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(1000);
    });

    expect(revokeObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:svg-download-url');
  });

  it('handles missing URL.revokeObjectURL cleanly in both deferred revocation and PNG export finally', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: jest.fn().mockReturnValue('blob:safe-revoke-url'),
    });
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    class FailingMockImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private currentSrc = '';
      get src(): string {
        return this.currentSrc;
      }
      set src(nextSrc: string) {
        this.currentSrc = nextSrc;
        queueMicrotask(() => {
          this.onerror?.();
        });
      }
    }
    global.Image = FailingMockImage as unknown as typeof Image;

    render(<ReceptionQrPoster tenantSlug="pk-alpha" point={samplePoint} qr={sampleQr} />);

    await user.click(screen.getByRole('button', { name: 'Tải SVG' }));
    expect(() => {
      act(() => {
        jest.advanceTimersByTime(1000);
      });
    }).not.toThrow();

    await user.click(screen.getByRole('button', { name: 'Tải PNG' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể tải xuống áp phích PNG. Vui lòng thử lại hoặc dùng định dạng SVG.'
    );
  });
});
