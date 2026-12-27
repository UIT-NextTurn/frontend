'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useTransition } from 'react';

import { LobbyAutoRecoveryView } from '@/components/ui/lobby-auto-recovery-view';
import { RouteRecoveryView } from '@/components/ui/route-recovery-view';

export type DiscoveryUnavailableSurface = 'customer' | 'lobby' | 'widget';

export interface DiscoveryUnavailableProps {
  message: string;
  surface?: DiscoveryUnavailableSurface;
  status?: number;
  eyebrow?: string;
  title?: string;
  description?: string;
}

const DEFAULT_CUSTOMER_EYEBROW = 'Cổng khách hàng';
const DEFAULT_CUSTOMER_TITLE = 'Không thể mở trang đặt lịch';
const DEFAULT_CUSTOMER_DESCRIPTION =
  'Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này hoặc quay về trang chủ.';
const CUSTOMER_FOOTER_NOTE = 'Nhấn Thử lại để kiểm tra lại kết nối ngay trên đường dẫn hiện tại.';

const DEFAULT_WIDGET_EYEBROW = 'Tiện ích đặt lịch';
const DEFAULT_WIDGET_TITLE = 'Không thể hiển thị tiện ích đặt lịch';
const DEFAULT_WIDGET_DESCRIPTION =
  'Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay trong khung này.';

/**
 * Mode-aware recovery state shown when the Tenant profile cannot be resolved
 * or is temporarily unavailable. Re-runs the Server Component lookup in place
 * via `router.refresh()` without rendering tenant-scoped discovery links.
 */
export function DiscoveryUnavailable({
  message,
  surface = 'customer',
  eyebrow,
  title,
  description,
}: DiscoveryUnavailableProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const handleRetry = useCallback(() => {
    if (isPending) {
      return;
    }
    startTransition(() => {
      router.refresh();
    });
  }, [isPending, router]);

  if (surface === 'lobby') {
    return (
      <LobbyAutoRecoveryView
        eyebrow={eyebrow}
        title={title}
        description={description}
        alertTitle="Cơ sở chưa sẵn sàng"
        alertMessage={message}
        retryDisabled={isPending}
        onRetry={handleRetry}
      />
    );
  }

  if (surface === 'widget') {
    return (
      <RouteRecoveryView
        mode="widget"
        eyebrow={eyebrow ?? DEFAULT_WIDGET_EYEBROW}
        title={title ?? DEFAULT_WIDGET_TITLE}
        description={description ?? DEFAULT_WIDGET_DESCRIPTION}
        alertTitle="Cơ sở chưa sẵn sàng"
        alertMessage={message}
        retryLabel={isPending ? 'Đang kết nối...' : 'Thử lại'}
        retryDisabled={isPending}
        onRetry={handleRetry}
      />
    );
  }

  return (
    <RouteRecoveryView
      mode="customer"
      eyebrow={eyebrow ?? DEFAULT_CUSTOMER_EYEBROW}
      title={title ?? DEFAULT_CUSTOMER_TITLE}
      description={description ?? DEFAULT_CUSTOMER_DESCRIPTION}
      alertTitle="Cơ sở chưa sẵn sàng"
      alertMessage={message}
      retryLabel={isPending ? 'Đang kết nối...' : 'Thử lại'}
      retryDisabled={isPending}
      onRetry={handleRetry}
      primaryAction={{ href: '/', label: 'Về trang chủ' }}
      footerNote={CUSTOMER_FOOTER_NOTE}
    />
  );
}
