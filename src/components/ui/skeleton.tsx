import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';

export type SkeletonSurface = 'surface' | 'customer' | 'platform' | 'bare';

const SURFACE_CLASSES: Record<SkeletonSurface, string> = {
  surface: 'rounded-nt-pane border border-nt-rule bg-nt-surface',
  customer: 'rounded-nt-pane border border-nt-rule bg-nt-customer-card',
  platform: 'rounded-nt-pane border border-nt-rule bg-nt-platform-surface',
  bare: '',
};

const KPI_CELL_SURFACE_CLASSES: Record<SkeletonSurface, string> = {
  surface: 'bg-nt-surface',
  customer: 'bg-nt-customer-card',
  platform: 'bg-nt-platform-surface',
  bare: 'bg-nt-surface',
};

const CARD_COLUMNS_CLASSES: Record<1 | 2 | 3, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
};

const KPI_COLUMNS_CLASSES: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-1 sm:grid-cols-2',
  3: 'grid-cols-1 sm:grid-cols-3',
  4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
};

const BOARD_COLUMNS_CLASSES: Record<2 | 3 | 4, string> = {
  2: 'grid-cols-1 md:grid-cols-2',
  3: 'grid-cols-1 md:grid-cols-3',
  4: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4',
};

function getStatusAriaProps(decorative: boolean) {
  if (decorative) {
    return { 'aria-hidden': true as const };
  }
  return {
    role: 'status' as const,
    'aria-live': 'polite' as const,
    'aria-busy': true as const,
  };
}

function createIndices(count: number): number[] {
  const safeCount = Math.max(0, count);
  const indices: number[] = [];
  for (let index = 0; index < safeCount; index += 1) {
    indices.push(index);
  }
  return indices;
}

export type SkeletonProps = ComponentProps<'div'>;

/**
 * Base Civic Porcelain skeleton placeholder block.
 * Decorative by default (`aria-hidden="true"`) and respects `prefers-reduced-motion`
 * via `motion-safe:animate-pulse`.
 */
export function Skeleton({ className, 'aria-hidden': ariaHidden = true, ...props }: SkeletonProps) {
  return (
    <div
      aria-hidden={ariaHidden}
      className={cn('rounded-nt-control bg-nt-well motion-safe:animate-pulse', className)}
      {...props}
    />
  );
}

export interface CardListSkeletonProps extends ComponentProps<'div'> {
  count?: number;
  columns?: 1 | 2 | 3;
  itemHeightClassName?: string;
  label?: string;
  surface?: SkeletonSurface;
  compact?: boolean;
  decorative?: boolean;
}

/**
 * Reserves vertical and horizontal geometry for stacked service/appointment cards
 * or multi-column time-slot chips.
 */
export function CardListSkeleton({
  count = 3,
  columns = 1,
  itemHeightClassName = 'h-12',
  label = 'Đang tải danh sách...',
  surface = 'surface',
  compact = false,
  decorative = false,
  className,
  ...props
}: CardListSkeletonProps) {
  const paddingClass = surface === 'bare' ? '' : compact ? 'p-3' : 'p-4';

  return (
    <div
      {...getStatusAriaProps(decorative)}
      className={cn(SURFACE_CLASSES[surface], paddingClass, className)}
      {...props}
    >
      {!decorative ? <span className="sr-only">{label}</span> : null}
      <div className={cn('grid', compact ? 'gap-2' : 'gap-3', CARD_COLUMNS_CLASSES[columns])}>
        {createIndices(count).map((index) => (
          <Skeleton key={index} className={cn('w-full', itemHeightClassName)} />
        ))}
      </div>
    </div>
  );
}

export interface TableSkeletonProps extends ComponentProps<'div'> {
  rows?: number;
  columns?: number;
  showHeader?: boolean;
  label?: string;
  surface?: SkeletonSurface;
  decorative?: boolean;
}

/**
 * Reserves table row and column geometry for admin directories, watchboards,
 * shift matrices, and log tables. Supports both standalone panes (`showHeader=true`)
 * and embedded `<tbody>` rendering (`showHeader=false`, `surface="bare"`).
 */
export function TableSkeleton({
  rows = 5,
  columns = 6,
  showHeader = true,
  label = 'Đang tải bảng dữ liệu...',
  surface = 'surface',
  decorative = false,
  className,
  ...props
}: TableSkeletonProps) {
  const colCount = Math.max(1, columns);
  const rowCount = Math.max(1, rows);

  return (
    <div
      {...getStatusAriaProps(decorative)}
      className={cn(surface !== 'bare' && 'overflow-hidden', SURFACE_CLASSES[surface], className)}
      {...props}
    >
      {!decorative ? <span className="sr-only">{label}</span> : null}

      {showHeader ? (
        <div
          aria-hidden="true"
          className="flex items-center gap-4 border-b border-nt-rule bg-nt-well/60 px-4 py-3"
        >
          {createIndices(colCount).map((colIndex) => (
            <Skeleton
              key={colIndex}
              className={cn('h-3.5 flex-1', colIndex === 0 ? 'max-w-[140px]' : '')}
            />
          ))}
        </div>
      ) : null}

      <div aria-hidden="true" className="divide-y divide-nt-rule">
        {createIndices(rowCount).map((rowIndex) => (
          <div key={rowIndex} className="flex items-center gap-4 px-4 py-3.5">
            {createIndices(colCount).map((colIndex) => (
              <Skeleton
                key={colIndex}
                className={cn(
                  'h-4 flex-1',
                  colIndex === 0 ? 'max-w-[160px]' : '',
                  colIndex === colCount - 1 ? 'max-w-[96px]' : ''
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export interface KpiGridSkeletonProps extends ComponentProps<'div'> {
  count?: number;
  columns?: 2 | 3 | 4;
  label?: string;
  surface?: SkeletonSurface;
  decorative?: boolean;
}

/**
 * Reserves KPI ledger geometry using Civic Porcelain hairline grid dividers (`bg-nt-rule` + `gap-px`).
 */
export function KpiGridSkeleton({
  count = 4,
  columns = 4,
  label = 'Đang tải chỉ số tổng quan...',
  surface = 'surface',
  decorative = false,
  className,
  ...props
}: KpiGridSkeletonProps) {
  return (
    <div
      {...getStatusAriaProps(decorative)}
      className={cn('overflow-hidden rounded-nt-pane border border-nt-rule bg-nt-rule', className)}
      {...props}
    >
      {!decorative ? <span className="sr-only">{label}</span> : null}
      <div aria-hidden="true" className={cn('grid gap-px', KPI_COLUMNS_CLASSES[columns])}>
        {createIndices(count).map((index) => (
          <div key={index} className={cn('space-y-3 p-4', KPI_CELL_SURFACE_CLASSES[surface])}>
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-3 w-36" />
          </div>
        ))}
      </div>
    </div>
  );
}

export interface BoardSkeletonProps extends ComponentProps<'div'> {
  columns?: 2 | 3 | 4;
  cardsPerColumn?: number;
  showDock?: boolean;
  label?: string;
  surface?: SkeletonSurface;
  decorative?: boolean;
}

/**
 * Reserves Counter Kanban board geometry (columns, ticket cards, and optional service dock).
 */
export function BoardSkeleton({
  columns = 3,
  cardsPerColumn = 3,
  showDock = true,
  label = 'Đang tải bảng điều phối...',
  surface = 'surface',
  decorative = false,
  className,
  ...props
}: BoardSkeletonProps) {
  return (
    <div
      {...getStatusAriaProps(decorative)}
      className={cn('flex min-h-0 flex-col gap-4 lg:flex-row lg:items-start', className)}
      {...props}
    >
      {!decorative ? <span className="sr-only">{label}</span> : null}

      <div
        aria-hidden="true"
        className={cn('grid min-w-0 flex-1 gap-4', BOARD_COLUMNS_CLASSES[columns])}
      >
        {createIndices(columns).map((colIndex) => (
          <div key={colIndex} className={cn(SURFACE_CLASSES[surface], 'flex flex-col gap-3 p-4')}>
            <div className="flex items-center justify-between gap-2 border-b border-nt-rule pb-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-5 w-8" />
            </div>
            <div className="space-y-2.5">
              {createIndices(cardsPerColumn).map((cardIndex) => (
                <div
                  key={cardIndex}
                  className="space-y-2 rounded-nt-control border border-nt-rule p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-5 w-20" />
                    <Skeleton className="h-4 w-16" />
                  </div>
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {showDock ? (
        <div
          aria-hidden="true"
          className={cn(SURFACE_CLASSES[surface], 'w-full space-y-3 p-4 lg:w-72 lg:shrink-0')}
        >
          <Skeleton className="h-4 w-32" />
          <div className="space-y-2">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface FormPaneSkeletonProps extends ComponentProps<'div'> {
  fields?: number;
  showActions?: boolean;
  label?: string;
  surface?: SkeletonSurface;
  decorative?: boolean;
}

/**
 * Reserves form, detail card, or configuration pane geometry (heading, inputs, and action buttons).
 */
export function FormPaneSkeleton({
  fields = 4,
  showActions = true,
  label = 'Đang tải biểu mẫu...',
  surface = 'surface',
  decorative = false,
  className,
  ...props
}: FormPaneSkeletonProps) {
  return (
    <div
      {...getStatusAriaProps(decorative)}
      className={cn(SURFACE_CLASSES[surface], surface !== 'bare' && 'p-5 sm:p-6', className)}
      {...props}
    >
      {!decorative ? <span className="sr-only">{label}</span> : null}

      <div aria-hidden="true" className="space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3.5 w-72 max-w-full" />
        </div>

        <div className="space-y-4">
          {createIndices(fields).map((index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-11 w-full" />
            </div>
          ))}
        </div>

        {showActions ? (
          <div className="flex items-center justify-end gap-3 border-t border-nt-rule pt-4">
            <Skeleton className="h-10 w-24" />
            <Skeleton className="h-10 w-32" />
          </div>
        ) : null}
      </div>
    </div>
  );
}
