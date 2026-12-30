'use client';

import { Download, Printer } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type {
  ReceptionPointItem,
  ReceptionQrPayload,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
import { cn } from '@/lib/utils';

export type PosterSize = 'A4' | 'A5';

export interface PosterPalette {
  surface: string;
  ink: string;
  inkMuted: string;
  brand: string;
  rule: string;
}

export interface ReceptionQrPosterProps {
  tenantSlug: string;
  point: ReceptionPointItem;
  qr: ReceptionQrPayload;
  onPrint?: () => void;
  secondaryActions?: ReactNode;
}

const POSTER_HEADLINE = 'Quét mã QR để lấy số thứ tự';
const POSTER_SCAN_INSTRUCTION = 'Mở camera điện thoại và hướng vào mã QR để đăng ký tiếp đón';
const DEFAULT_SERVICE_LABEL = 'Tiếp đón chung';
const DEFAULT_LOCATION_LABEL = 'Khu vực tiếp đón';

const POSTER_DIMENSIONS: Record<
  PosterSize,
  {
    width: number;
    height: number;
    accentHeight: number;
    qrSize: number;
    qrBoxPadding: number;
    facilityFontSize: number;
    headlineFontSize: number;
    subtitleFontSize: number;
    instructionFontSize: number;
    footerFontSize: number;
  }
> = {
  A4: {
    width: 794,
    height: 1123,
    accentHeight: 20,
    qrSize: 400,
    qrBoxPadding: 28,
    facilityFontSize: 22,
    headlineFontSize: 44,
    subtitleFontSize: 24,
    instructionFontSize: 22,
    footerFontSize: 20,
  },
  A5: {
    width: 559,
    height: 794,
    accentHeight: 16,
    qrSize: 280,
    qrBoxPadding: 20,
    facilityFontSize: 16,
    headlineFontSize: 31,
    subtitleFontSize: 17,
    instructionFontSize: 16,
    footerFontSize: 15,
  },
};

function toHexColor(red: number, green: number, blue: number): string {
  return '#' + [red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('');
}

function readCssHexToken(tokenName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const raw = window.getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
  return raw.startsWith('#') ? raw : fallback;
}

function resolvePosterPalette(): PosterPalette {
  return {
    surface: readCssHexToken('--nt-surface', toHexColor(255, 255, 255)),
    ink: readCssHexToken('--nt-ink', toHexColor(19, 34, 29)),
    inkMuted: readCssHexToken('--nt-ink-muted', toHexColor(70, 89, 82)),
    brand: readCssHexToken('--nt-brand', toHexColor(14, 90, 79)),
    rule: readCssHexToken('--nt-rule', toHexColor(212, 220, 216)),
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function sanitizeFileSegment(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'qr-poster';
}

function getPosterFileName(pointCode: string, size: PosterSize, format: 'svg' | 'png'): string {
  return `nextturn-qr-${sanitizeFileSegment(pointCode)}-${size.toLowerCase()}.${format}`;
}

export interface BuildPosterSvgOptions {
  size: PosterSize;
  facilityName: string;
  subtitle: string;
  footerText: string;
  qrSvgElement: SVGSVGElement;
  palette: PosterPalette;
}

function buildPosterSvgMarkup({
  size,
  facilityName,
  subtitle,
  footerText,
  qrSvgElement,
  palette,
}: BuildPosterSvgOptions): string {
  const dims = POSTER_DIMENSIONS[size];
  const centerX = dims.width / 2;
  const qrViewBox = qrSvgElement.getAttribute('viewBox') ?? '0 0 29 29';
  const qrInnerMarkup = qrSvgElement.innerHTML;

  const qrBoxSize = dims.qrSize + dims.qrBoxPadding * 2;
  const qrBoxX = (dims.width - qrBoxSize) / 2;
  const qrBoxY = Math.round(dims.height * 0.29);
  const qrX = qrBoxX + dims.qrBoxPadding;
  const qrY = qrBoxY + dims.qrBoxPadding;

  const facilityY = Math.round(dims.height * 0.11);
  const headlineY = Math.round(dims.height * 0.175);
  const subtitleY = Math.round(dims.height * 0.225);
  const instructionY = qrBoxY + qrBoxSize + Math.round(dims.height * 0.065);
  const dividerY = Math.round(dims.height * 0.885);
  const footerY = Math.round(dims.height * 0.935);
  const horizontalMargin = Math.round(dims.width * 0.09);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.width}" height="${dims.height}" viewBox="0 0 ${dims.width} ${dims.height}" role="img" aria-label="${escapeXml(POSTER_HEADLINE)}">`,
    `  <rect width="${dims.width}" height="${dims.height}" fill="${palette.surface}" />`,
    `  <rect x="0" y="0" width="${dims.width}" height="${dims.accentHeight}" fill="${palette.brand}" />`,
    `  <text x="${centerX}" y="${facilityY}" text-anchor="middle" font-family="'Be Vietnam Pro', 'Inter', Arial, sans-serif" font-size="${dims.facilityFontSize}" font-weight="700" letter-spacing="1.5" fill="${palette.brand}">${escapeXml(facilityName)}</text>`,
    `  <text x="${centerX}" y="${headlineY}" text-anchor="middle" font-family="'Be Vietnam Pro', 'Inter', Arial, sans-serif" font-size="${dims.headlineFontSize}" font-weight="700" fill="${palette.ink}">${escapeXml(POSTER_HEADLINE)}</text>`,
    `  <text x="${centerX}" y="${subtitleY}" text-anchor="middle" font-family="'Be Vietnam Pro', 'Inter', Arial, sans-serif" font-size="${dims.subtitleFontSize}" font-weight="500" fill="${palette.inkMuted}">${escapeXml(subtitle)}</text>`,
    `  <rect x="${qrBoxX}" y="${qrBoxY}" width="${qrBoxSize}" height="${qrBoxSize}" rx="18" fill="${palette.surface}" stroke="${palette.rule}" stroke-width="2" />`,
    `  <svg x="${qrX}" y="${qrY}" width="${dims.qrSize}" height="${dims.qrSize}" viewBox="${escapeXml(qrViewBox)}">${qrInnerMarkup}</svg>`,
    `  <text x="${centerX}" y="${instructionY}" text-anchor="middle" font-family="'Be Vietnam Pro', 'Inter', Arial, sans-serif" font-size="${dims.instructionFontSize}" font-weight="400" fill="${palette.inkMuted}">${escapeXml(POSTER_SCAN_INSTRUCTION)}</text>`,
    `  <line x1="${horizontalMargin}" y1="${dividerY}" x2="${dims.width - horizontalMargin}" y2="${dividerY}" stroke="${palette.rule}" stroke-width="2" />`,
    `  <text x="${centerX}" y="${footerY}" text-anchor="middle" font-family="'JetBrains Mono', 'Inter', monospace" font-size="${dims.footerFontSize}" font-weight="600" fill="${palette.inkMuted}">${escapeXml(footerText)}</text>`,
    '</svg>',
  ].join('\n');
}

function safeRevokeObjectUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ tạo tệp tải xuống.');
  }
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    safeRevokeObjectUrl(objectUrl);
  }, 1000);
}

async function renderSvgToPngBlob(
  svgMarkup: string,
  width: number,
  height: number,
  surfaceColor: string
): Promise<Blob> {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ xuất ảnh PNG.');
  }

  const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Không thể dựng hình ảnh áp phích để xuất PNG.'));
      img.src = svgUrl;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Trình duyệt không hỗ trợ canvas 2D để xuất ảnh PNG.');
    }

    context.fillStyle = surfaceColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });

    if (!pngBlob) {
      throw new Error('Không thể tạo tệp PNG từ áp phích QR.');
    }

    return pngBlob;
  } finally {
    safeRevokeObjectUrl(svgUrl);
  }
}

/**
 * Dedicated print-ready QR poster preview and SVG/PNG exporter for `STATIC`
 * reception points. Renders clean A4/A5 customer check-in posters without
 * admin chrome during `window.print()`.
 */
export function ReceptionQrPoster({
  tenantSlug,
  point,
  qr,
  onPrint,
  secondaryActions,
}: ReceptionQrPosterProps) {
  const [posterSize, setPosterSize] = useState<PosterSize>('A4');
  const [exportError, setExportError] = useState<string | null>(null);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const qrSvgRef = useRef<SVGSVGElement | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const palette = useMemo(() => resolvePosterPalette(), []);

  const facilityName = (qr.tenantCode?.trim() || tenantSlug).toUpperCase();
  const serviceLabel = point.serviceName?.trim() || qr.serviceName?.trim() || DEFAULT_SERVICE_LABEL;
  const locationLabel =
    point.locationLabel?.trim() || qr.locationLabel?.trim() || DEFAULT_LOCATION_LABEL;
  const subtitle = `${point.pointName} · ${serviceLabel}`;
  const footerText = `${point.pointCode} · ${locationLabel}`;

  const handlePrint = () => {
    setExportError(null);
    if (onPrint) {
      onPrint();
      return;
    }
    window.print();
  };

  const handleDownloadSvg = () => {
    setExportError(null);
    const svgElement = qrSvgRef.current;
    if (!svgElement) {
      setExportError('Không thể xuất áp phích SVG lúc này. Vui lòng thử lại.');
      return;
    }

    try {
      const svgMarkup = buildPosterSvgMarkup({
        size: posterSize,
        facilityName,
        subtitle,
        footerText,
        qrSvgElement: svgElement,
        palette,
      });
      const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      triggerBlobDownload(blob, getPosterFileName(point.pointCode, posterSize, 'svg'));
    } catch {
      setExportError('Không thể tải xuống áp phích SVG. Vui lòng thử lại.');
    }
  };

  const handleDownloadPng = async () => {
    setExportError(null);
    const svgElement = qrSvgRef.current;
    if (!svgElement) {
      setExportError('Không thể xuất áp phích PNG lúc này. Vui lòng thử lại.');
      return;
    }

    setIsExportingPng(true);
    try {
      const dims = POSTER_DIMENSIONS[posterSize];
      const svgMarkup = buildPosterSvgMarkup({
        size: posterSize,
        facilityName,
        subtitle,
        footerText,
        qrSvgElement: svgElement,
        palette,
      });
      const pngBlob = await renderSvgToPngBlob(svgMarkup, dims.width, dims.height, palette.surface);
      if (!isMountedRef.current) {
        return;
      }
      triggerBlobDownload(pngBlob, getPosterFileName(point.pointCode, posterSize, 'png'));
    } catch {
      if (isMountedRef.current) {
        setExportError(
          'Không thể tải xuống áp phích PNG. Vui lòng thử lại hoặc dùng định dạng SVG.'
        );
      }
    } finally {
      if (isMountedRef.current) {
        setIsExportingPng(false);
      }
    }
  };

  return (
    <div className="space-y-3 print:space-y-0">
      <div className="flex items-center justify-between gap-2 print:hidden">
        <span className="text-sm font-semibold text-nt-ink">Xem trước áp phích in</span>
        <div
          role="group"
          aria-label="Chọn khổ giấy"
          className="inline-flex rounded-nt-control border border-nt-rule-strong bg-nt-well p-0.5"
        >
          {(['A4', 'A5'] as const).map((size) => {
            const active = posterSize === size;
            return (
              <Button
                key={size}
                type="button"
                variant={active ? 'secondary' : 'ghost'}
                size="xs"
                aria-pressed={active}
                onClick={() => {
                  setPosterSize(size);
                  setExportError(null);
                }}
                className={cn(
                  'min-h-[28px] px-2.5 text-xs',
                  active
                    ? 'bg-nt-surface text-nt-ink hover:bg-nt-surface forced-colors:border-2'
                    : 'border border-transparent text-nt-ink-muted hover:text-nt-ink'
                )}
              >
                {size}
              </Button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-center rounded-nt-pane border border-nt-rule bg-nt-paper p-4 print:block print:border-0 print:bg-nt-surface print:p-0">
        <article
          data-testid="reception-qr-poster"
          data-qr-poster-size={posterSize}
          className={cn(
            'flex w-full flex-col items-center overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-surface text-center transition-all duration-150 motion-reduce:transition-none print:mx-auto print:w-full print:max-w-none print:rounded-none print:border-0',
            posterSize === 'A5' ? 'max-w-[270px]' : 'max-w-[320px]'
          )}
        >
          <div className="h-2 w-full bg-nt-brand print:h-3" aria-hidden="true" />
          <div className="flex w-full flex-col items-center px-5 py-6 print:px-10 print:py-12">
            <p className="text-[11px] font-semibold tracking-wider text-nt-brand uppercase print:text-sm">
              {facilityName}
            </p>
            <h3 className="mt-2 text-lg leading-snug font-semibold text-nt-ink print:mt-4 print:text-3xl">
              {POSTER_HEADLINE}
            </h3>
            <p className="mt-1 text-xs text-nt-ink-muted print:mt-2 print:text-lg">{subtitle}</p>

            <div className="my-4 rounded-nt-control border border-nt-rule bg-nt-surface p-3 print:my-8 print:p-5">
              <QRCodeSVG
                ref={qrSvgRef}
                value={qr.checkInUrl}
                size={posterSize === 'A5' ? 164 : 188}
                level="M"
                includeMargin
                fgColor={palette.ink}
                bgColor={palette.surface}
                role="img"
                aria-label={`Mã QR check-in ${point.pointName}`}
                className="mx-auto print:h-72 print:w-72"
              />
            </div>

            <p className="max-w-[240px] text-xs text-nt-ink-muted print:max-w-md print:text-base">
              {POSTER_SCAN_INSTRUCTION}
            </p>

            <div className="mt-4 w-full border-t border-nt-rule pt-3 print:mt-8 print:pt-5">
              <p className="font-tabular text-[11px] font-semibold tracking-wide text-nt-ink-muted print:text-sm">
                {footerText}
              </p>
            </div>
          </div>
        </article>
      </div>

      {exportError && (
        <Alert variant="destructive" className="print:hidden">
          <AlertDescription>{exportError}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
        <Button
          type="button"
          variant="default"
          size="sm"
          className="min-h-[38px] text-xs"
          onClick={handlePrint}
        >
          <Printer className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>In áp phích QR</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-[38px] text-xs"
          disabled={isExportingPng}
          onClick={() => void handleDownloadPng()}
        >
          <Download className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{isExportingPng ? 'Đang xuất PNG…' : 'Tải PNG'}</span>
        </Button>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-[38px] text-xs"
          onClick={handleDownloadSvg}
        >
          <span>Tải SVG</span>
        </Button>

        {secondaryActions}
      </div>
    </div>
  );
}
