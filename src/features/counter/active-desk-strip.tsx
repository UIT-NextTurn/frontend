'use client';

import { RefreshCw } from 'lucide-react';
import type { RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MAX_CALL_LABEL_LENGTH } from './counter-queue-storage';
import type { CounterService } from './counter-snapshot.schema';
import { cn } from '@/lib/utils';

export interface ActiveDeskStripProps {
  services: CounterService[];
  selectedServiceId: string | null;
  onServiceChange: (serviceId: string | null) => void;
  callLabel: string;
  onCallLabelChange: (value: string) => void;
  onCallLabelBlur: () => void;
  callLabelError: string | null;
  callLabelInputRef: RefObject<HTMLInputElement | null>;
  recentCallLabels: string[];
  onSelectRecentCallLabel: (label: string) => void;
  countdownSeconds: number;
  isRefreshing: boolean;
  onRefresh: () => void;
}

/**
 * Pinned 64px Active Desk strip for the Counter Workstation: Service scope
 * selector, free-text Call Label input with recent quick picks, and the shared
 * 10-second refresh countdown with a manual refresh control.
 */
export function ActiveDeskStrip({
  services,
  selectedServiceId,
  onServiceChange,
  callLabel,
  onCallLabelChange,
  onCallLabelBlur,
  callLabelError,
  callLabelInputRef,
  recentCallLabels,
  onSelectRecentCallLabel,
  countdownSeconds,
  isRefreshing,
  onRefresh,
}: ActiveDeskStripProps) {
  return (
    <div
      data-testid="active-desk-strip"
      className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-4 overflow-x-auto border-b border-nt-rule bg-nt-surface px-4"
    >
      <div className="flex shrink-0 items-center gap-2">
        <Label htmlFor="counter-service-scope" className="whitespace-nowrap">
          Dịch vụ đang phụ trách
        </Label>
        <select
          id="counter-service-scope"
          value={selectedServiceId ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            onServiceChange(value === '' ? null : value);
          }}
          className="h-10 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-2.5 text-sm text-nt-ink transition-colors duration-150 focus-visible:border-nt-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/15 motion-reduce:transition-none"
        >
          <option value="">Chọn dịch vụ</option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.serviceName}
            </option>
          ))}
        </select>
      </div>

      <div className="flex shrink-0 flex-col justify-center gap-0.5">
        <div className="flex items-center gap-2">
          <Label htmlFor="counter-call-label" className="whitespace-nowrap">
            Quầy phục vụ
          </Label>
          <Input
            id="counter-call-label"
            ref={callLabelInputRef}
            value={callLabel}
            onChange={(event) => onCallLabelChange(event.target.value)}
            onBlur={onCallLabelBlur}
            maxLength={MAX_CALL_LABEL_LENGTH}
            placeholder="Ví dụ: Quầy 02"
            aria-invalid={callLabelError ? 'true' : undefined}
            aria-describedby={callLabelError ? 'counter-call-label-error' : undefined}
            className="h-10 min-h-[40px] w-44 py-1.5"
          />
        </div>
        {callLabelError && (
          <p
            id="counter-call-label-error"
            role="alert"
            className="text-xs font-medium leading-tight text-nt-crimson-ink"
          >
            {callLabelError}
          </p>
        )}
      </div>

      {recentCallLabels.length > 0 && (
        <div
          role="group"
          aria-label="Quầy phục vụ gần đây"
          className="flex shrink-0 items-center gap-1.5"
        >
          {recentCallLabels.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => onSelectRecentCallLabel(label)}
              className="rounded-nt-instrument border border-nt-rule bg-nt-well px-1.5 py-0.5 text-[11px] font-medium text-nt-ink-muted transition-colors hover:bg-nt-brand-wash hover:text-nt-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border motion-reduce:transition-none"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <span
          data-testid="refresh-countdown"
          className="font-tabular whitespace-nowrap font-mono text-xs text-nt-ink-muted"
        >
          Làm mới sau {countdownSeconds}s
        </span>
        <Button
          variant="secondary"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          aria-busy={isRefreshing ? 'true' : undefined}
          className="h-10 min-h-[40px]"
        >
          <RefreshCw
            className={cn('h-4 w-4', isRefreshing && 'animate-spin motion-reduce:animate-none')}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>Làm mới</span>
        </Button>
      </div>
    </div>
  );
}
