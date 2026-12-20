'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { PAGE_SIZE_OPTIONS, type PageSize } from '@/lib/bff/pagination';

export interface TablePaginationProps {
  page: number;
  size: PageSize;
  totalElements: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onSizeChange: (nextSize: PageSize) => void;
}

/**
 * Standardized 1-based pagination footer for Tenant Administrator tables.
 */
export function TablePagination({
  page,
  size,
  totalElements,
  totalPages,
  onPageChange,
  onSizeChange,
}: TablePaginationProps) {
  const safeTotalPages = Math.max(1, totalPages);
  const start = totalElements === 0 ? 0 : (page - 1) * size + 1;
  const end = Math.min(page * size, totalElements);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-nt-rule bg-nt-surface px-4 py-3 text-xs text-nt-ink-muted">
      <div className="flex items-center gap-3">
        <span className="font-tabular">
          Hiển thị <strong className="text-nt-ink">{start}</strong>–
          <strong className="text-nt-ink">{end}</strong> trên{' '}
          <strong className="text-nt-ink">{totalElements}</strong> bản ghi
        </span>

        <label className="inline-flex items-center gap-1.5">
          <span>Mỗi trang</span>
          <select
            aria-label="Số bản ghi mỗi trang"
            value={size}
            onChange={(event) => onSizeChange(Number(event.target.value) as PageSize)}
            className="h-8 rounded-nt-control border border-nt-rule-strong bg-nt-surface px-2 text-xs text-nt-ink focus:border-nt-brand focus:outline-none"
          >
            {PAGE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2">
        <span className="font-tabular">
          Trang <strong className="text-nt-ink">{page}</strong> / {safeTotalPages}
        </span>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-[32px] px-2.5"
          aria-label="Trang trước"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-[32px] px-2.5"
          aria-label="Trang tiếp"
          disabled={page >= safeTotalPages}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
