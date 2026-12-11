'use client';

import { AlertTriangle, Inbox, RefreshCw, Search } from 'lucide-react';
import { parseAsString, useQueryState } from 'nuqs';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import type { PublicService } from './discovery.schemas';
import { ServiceCard } from './service-card';
import { filterServicesByKeyword } from './service-filter';

export const SERVICE_SEARCH_QUERY_KEY = 'q';

export interface ServiceDiscoveryListProps {
  tenantSlug: string;
  services: PublicService[] | undefined;
  isPending: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  onSelectService?: (service: PublicService) => void;
}

/**
 * Keyword-filtered Service list. The keyword lives in the URL through `nuqs`
 * so a filtered view survives reloads and can be linked to. The component owns
 * no page header, navigation, or footer so the Widget can mount it directly.
 */
export function ServiceDiscoveryList({
  tenantSlug,
  services,
  isPending,
  errorMessage,
  onRetry,
  onSelectService,
}: ServiceDiscoveryListProps) {
  const [keyword, setKeyword] = useQueryState(
    SERVICE_SEARCH_QUERY_KEY,
    parseAsString.withDefault('').withOptions({ history: 'replace', shallow: true })
  );

  const activeServices = services ?? [];
  const visibleServices = filterServicesByKeyword(activeServices, keyword);

  function renderContent() {
    if (isPending) {
      return (
        <div
          role="status"
          aria-live="polite"
          className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-4"
        >
          <p className="text-sm text-nt-ink-muted">Đang tải danh sách dịch vụ...</p>
          {[0, 1, 2].map((row) => (
            <div
              key={row}
              aria-hidden="true"
              className="h-10 rounded-nt-control bg-nt-well motion-safe:animate-pulse"
            />
          ))}
        </div>
      );
    }

    if (errorMessage !== null) {
      return (
        <Alert variant="destructive" className="space-y-3">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Không thể tải danh sách dịch vụ</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{errorMessage}</p>
            <Button type="button" variant="secondary" size="default" onClick={onRetry}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      );
    }

    if (activeServices.length === 0) {
      return (
        <div className="flex items-start gap-3 rounded-nt-pane border border-dashed border-nt-rule bg-nt-customer-card px-4 py-5">
          <Inbox className="mt-0.5 h-5 w-5 shrink-0 text-nt-ink-subtle" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-nt-ink">
              Cơ sở chưa có dịch vụ nào đang hoạt động.
            </p>
            <p className="text-sm text-nt-ink-muted">
              Vui lòng quay lại sau hoặc liên hệ cơ sở để được hỗ trợ.
            </p>
          </div>
        </div>
      );
    }

    if (visibleServices.length === 0) {
      return (
        <div className="flex items-start gap-3 rounded-nt-pane border border-dashed border-nt-rule bg-nt-customer-card px-4 py-5">
          <Search className="mt-0.5 h-5 w-5 shrink-0 text-nt-ink-subtle" aria-hidden="true" />
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-nt-ink">Không tìm thấy dịch vụ phù hợp</p>
              <p className="text-sm text-nt-ink-muted">
                {`Không có dịch vụ nào khớp với từ khóa "${keyword.trim()}".`}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={() => void setKeyword('')}
            >
              Xóa từ khóa
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {visibleServices.map((service) => (
          <ServiceCard
            key={service.id}
            tenantSlug={tenantSlug}
            service={service}
            onSelectService={onSelectService}
          />
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="service-discovery-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2
          id="service-discovery-heading"
          className="text-base font-semibold leading-[1.38] text-nt-ink"
        >
          Dịch vụ
        </h2>
        {!isPending && errorMessage === null ? (
          <p className="text-xs text-nt-ink-muted">
            {activeServices.length} dịch vụ đang hoạt động
          </p>
        ) : null}
      </div>

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-nt-ink-subtle"
        />
        <Input
          type="search"
          aria-label="Tìm kiếm dịch vụ"
          enterKeyHint="search"
          placeholder="Tìm theo tên hoặc mã dịch vụ"
          value={keyword}
          onChange={(event) => void setKeyword(event.target.value)}
          className="pl-9"
        />
      </div>

      {renderContent()}
    </section>
  );
}
