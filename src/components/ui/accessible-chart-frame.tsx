'use client';

import { Table2 } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { DataTable, DataTableCaption, DataTableHead } from '@/components/ui/data-table';
import { cn } from '@/lib/utils';

export interface AccessibleChartColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface AccessibleChartRow {
  key: string;
  cells: ReadonlyArray<ReactNode>;
}

export interface AccessibleChartRenderContext {
  isTableExpanded: boolean;
  summaryId: string;
  titleId: string;
}

export interface AccessibleChartFrameProps {
  title: string;
  summary: string;
  columns: ReadonlyArray<AccessibleChartColumn>;
  rows: ReadonlyArray<AccessibleChartRow>;
  tableCaption?: string;
  emptyMessage?: string;
  showTitle?: boolean;
  defaultExpanded?: boolean;
  className?: string;
  children: ReactNode | ((context: AccessibleChartRenderContext) => ReactNode);
}

/**
 * Shared accessible frame for SVG charts (WCAG 2.2 SC 1.1.1 — G74, G92, ARIA15).
 * Provides an accessible title, an `aria-describedby` summary, and a semantic HTML
 * data table that is visually hidden by default for screen readers and expandable
 * on demand for keyboard and low-vision users. Marks the SVG subtree `aria-hidden="true"`
 * while the table is visually expanded to avoid duplicate announcements.
 */
export function AccessibleChartFrame({
  title,
  summary,
  columns,
  rows,
  tableCaption,
  emptyMessage = 'Không có dữ liệu.',
  showTitle = false,
  defaultExpanded = false,
  className,
  children,
}: AccessibleChartFrameProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `chart-title-${safeId}`;
  const summaryId = `chart-summary-${safeId}`;
  const tableContainerId = `chart-table-${safeId}`;

  const [isTableExpanded, setIsTableExpanded] = useState(defaultExpanded);

  const renderedChart =
    typeof children === 'function' ? children({ isTableExpanded, summaryId, titleId }) : children;

  return (
    <figure
      role="group"
      aria-labelledby={titleId}
      aria-describedby={summaryId}
      className={cn('space-y-2', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption
          id={titleId}
          className={showTitle ? 'text-sm font-semibold text-nt-ink' : 'sr-only'}
        >
          {title}
        </figcaption>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-expanded={isTableExpanded}
          aria-controls={tableContainerId}
          onClick={() => setIsTableExpanded((prev) => !prev)}
          className="ml-auto min-h-8 gap-1.5 bg-nt-surface px-2.5 text-xs text-nt-ink-muted hover:text-nt-ink"
        >
          <Table2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          <span>{isTableExpanded ? 'Ẩn bảng dữ liệu' : 'Xem bảng dữ liệu'}</span>
        </Button>
      </div>

      <p id={summaryId} className="sr-only">
        {summary}
      </p>

      <div aria-hidden={isTableExpanded ? 'true' : undefined}>{renderedChart}</div>

      <div
        id={tableContainerId}
        tabIndex={isTableExpanded ? 0 : undefined}
        role={isTableExpanded ? 'region' : undefined}
        aria-label={isTableExpanded ? (tableCaption ?? `Bảng dữ liệu: ${title}`) : undefined}
        className={cn(
          isTableExpanded
            ? 'mt-3 max-h-64 overflow-auto rounded-nt-control border border-nt-rule bg-nt-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nt-focus-ring'
            : 'sr-only'
        )}
      >
        {rows.length === 0 ? (
          <p className="px-3 py-2 text-xs text-nt-ink-muted">{emptyMessage}</p>
        ) : (
          <DataTable className="text-xs">
            <DataTableCaption>{tableCaption ?? `Bảng dữ liệu: ${title}`}</DataTableCaption>
            <thead>
              <tr className="border-b border-nt-rule bg-nt-paper font-semibold text-nt-ink-muted">
                {columns.map((column) => (
                  <DataTableHead
                    key={column.key}
                    className={cn('px-3 py-2', column.align === 'right' && 'text-right')}
                  >
                    {column.label}
                  </DataTableHead>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-nt-rule">
              {rows.map((row) => (
                <tr key={row.key}>
                  {row.cells.map((cell, cellIndex) => {
                    const column = columns[cellIndex];
                    return (
                      <td
                        key={`${row.key}-${column?.key ?? cellIndex}`}
                        className={cn(
                          'px-3 py-1.5 text-nt-ink',
                          column?.align === 'right' && 'font-tabular text-right'
                        )}
                      >
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>
    </figure>
  );
}
