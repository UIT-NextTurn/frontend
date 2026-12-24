'use client';

import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';

import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

import './globals.css';

export interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Root-level error boundary replacing `RootLayout` when an unhandled error
 * escapes the application shell. Renders its own `<html lang="vi">` and
 * `<body>` elements in Vietnamese.
 */
export default function GlobalError({ reset }: GlobalErrorProps) {
  return (
    <html lang="vi">
      <body className="min-h-screen bg-nt-paper font-sans text-nt-ink antialiased">
        <RouteRecoveryView
          mode="operational"
          eyebrow="Sự cố nền tảng"
          title="Ứng dụng gặp sự cố ngoài ý muốn"
          description="Nền tảng NextTurn không thể hiển thị trang này ngay lúc này. Bạn có thể thử tải lại hoặc quay về trang chủ."
          alertTitle="Không thể khởi tạo giao diện"
          alertMessage="Đã xảy ra lỗi tạm thời trong quá trình xử lý. Vui lòng thử lại sau giây lát."
          retryLabel="Thử lại"
          onRetry={reset}
          primaryAction={{
            href: '/',
            label: 'Về trang chủ',
            useNativeAnchor: true,
          }}
        />
      </body>
    </html>
  );
}
