'use client';

import { useState, type FormEvent } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogCloseButton,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { RadioCardGroup, RadioCardItem } from '@/components/ui/radio-card-group';
import type { PublicService } from '@/features/discovery/discovery.schemas';
import { formatVnd } from '@/lib/format/vnd';

export interface ServiceSwitcherSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  services: readonly PublicService[];
  selectedServiceId: string | null;
  presentation?: 'web' | 'widget';
  onSelectService: (serviceId: string) => void;
}

/**
 * Modal bottom sheet (mobile) / centered dialog (desktop) for switching the
 * active booking service without shifting Step 1 controls beneath it.
 */
export function ServiceSwitcherSheet({
  open,
  onOpenChange,
  services,
  selectedServiceId,
  presentation = 'web',
  onSelectService,
}: ServiceSwitcherSheetProps) {
  const [draftServiceId, setDraftServiceId] = useState<string | null>(selectedServiceId);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraftServiceId(selectedServiceId);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!draftServiceId) {
      return;
    }
    if (draftServiceId !== selectedServiceId) {
      onSelectService(draftServiceId);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        align="bottom-sm-center"
        data-presentation={presentation}
        showCloseButton={false}
        overlayClassName="bg-nt-ink/45 backdrop-blur-[1px]"
        className="flex max-h-[min(85dvh,640px)] flex-col overflow-hidden rounded-nt-ticket bg-nt-customer-card p-0"
      >
        <div
          aria-hidden="true"
          className="flex w-full shrink-0 justify-center pt-2.5 pb-1 sm:hidden"
        >
          <div className="h-1 w-9 rounded-full bg-nt-rule-strong" />
        </div>

        <div className="shrink-0 border-b border-nt-rule px-5 pt-2 pb-3 sm:pt-5">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="text-lg font-bold leading-snug text-nt-ink">
              Chọn dịch vụ
            </DialogTitle>
            <DialogCloseButton label="Đóng" className="-mr-2" />
          </div>
          <DialogDescription className="mt-1 text-sm text-nt-ink-muted">
            Chọn dịch vụ bạn muốn đặt lịch hẹn.
          </DialogDescription>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            <RadioCardGroup
              aria-label="Chọn dịch vụ"
              value={draftServiceId ?? ''}
              onValueChange={setDraftServiceId}
              className="flex flex-col gap-2.5"
            >
              {services.map((service) => (
                <RadioCardItem
                  key={service.id}
                  value={service.id}
                  tone="tenant"
                  className="min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-nt-ink">
                      {service.serviceName}
                    </p>
                    <p className="font-tabular text-xs text-nt-ink-muted">
                      {service.standardDuration} phút
                    </p>
                  </div>
                  <span className="shrink-0 font-tabular text-sm font-bold text-nt-ink">
                    {formatVnd(service.price)}
                  </span>
                </RadioCardItem>
              ))}
            </RadioCardGroup>
          </div>

          <DialogFooter className="shrink-0 border-t border-nt-rule px-5 py-3 pt-3">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={!draftServiceId}
              className="bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              Xác nhận
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
