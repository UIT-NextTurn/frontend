'use client';

import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ComponentPropsWithoutRef, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type DataTableSortDirection = 'asc' | 'desc' | 'none';
export type AriaSortValue = 'ascending' | 'descending' | 'none';

export function toAriaSort(direction?: DataTableSortDirection | null): AriaSortValue | undefined {
  if (direction === undefined || direction === null) {
    return undefined;
  }
  if (direction === 'asc') {
    return 'ascending';
  }
  if (direction === 'desc') {
    return 'descending';
  }
  return 'none';
}

export type DataTableProps = ComponentPropsWithoutRef<'table'>;

/**
 * Semantic HTML table wrapper enforcing consistent layout across admin tables.
 */
export function DataTable({ className, ...props }: DataTableProps) {
  return <table className={cn('w-full border-collapse text-left text-sm', className)} {...props} />;
}

export type DataTableCaptionProps = ComponentPropsWithoutRef<'caption'> & {
  visible?: boolean;
};

/**
 * Semantic `<caption>` helper. Visually hidden by default when the surrounding
 * section already provides a heading, while remaining announced to screen readers.
 */
export function DataTableCaption({ className, visible = false, ...props }: DataTableCaptionProps) {
  return (
    <caption
      className={cn(
        visible
          ? 'border-b border-nt-rule px-4 py-2 text-left text-xs font-medium text-nt-ink-muted'
          : 'sr-only',
        className
      )}
      {...props}
    />
  );
}

export type DataTableHeadProps = Omit<ComponentPropsWithoutRef<'th'>, 'scope'> & {
  scope?: 'col' | 'colgroup';
  sortDirection?: DataTableSortDirection | null;
};

/**
 * Semantic column header enforcing `<th scope="col">` and optional `aria-sort`.
 */
export function DataTableHead({
  className,
  scope = 'col',
  sortDirection,
  ...props
}: DataTableHeadProps) {
  const ariaSort = toAriaSort(sortDirection);
  return (
    <th scope={scope} aria-sort={ariaSort} className={cn('px-4 py-3', className)} {...props} />
  );
}

export type DataTableRowHeadProps = Omit<ComponentPropsWithoutRef<'th'>, 'scope'> & {
  scope?: 'row' | 'rowgroup';
};

/**
 * Semantic row header enforcing `<th scope="row">` with left-aligned normal-weight defaults.
 */
export function DataTableRowHead({ className, scope = 'row', ...props }: DataTableRowHeadProps) {
  return (
    <th scope={scope} className={cn('px-4 py-3 text-left font-normal', className)} {...props} />
  );
}

export interface DataTableSortableHeadProps extends Omit<
  ComponentPropsWithoutRef<'th'>,
  'scope' | 'children'
> {
  label: ReactNode;
  sortDirection: DataTableSortDirection;
  onSort: () => void;
  align?: 'left' | 'right';
  buttonClassName?: string;
}

/**
 * Sortable column header enforcing `<th scope="col">` and accurate `aria-sort`
 * (`ascending`, `descending`, or `none`) paired with a keyboard-accessible sort button.
 */
export function DataTableSortableHead({
  label,
  sortDirection,
  onSort,
  align = 'left',
  className,
  buttonClassName,
  ...props
}: DataTableSortableHeadProps) {
  const ariaSort = toAriaSort(sortDirection) ?? 'none';

  return (
    <th
      scope="col"
      aria-sort={ariaSort}
      className={cn('px-2 py-1', align === 'right' && 'text-right', className)}
      {...props}
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onSort}
        className={cn(
          'px-2 text-xs font-semibold text-nt-ink-muted hover:text-nt-ink',
          buttonClassName
        )}
      >
        <span>{label}</span>
        {sortDirection === 'asc' ? (
          <ArrowUp className="h-3.5 w-3.5 text-nt-brand" strokeWidth={1.75} aria-hidden="true" />
        ) : sortDirection === 'desc' ? (
          <ArrowDown className="h-3.5 w-3.5 text-nt-brand" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <ArrowUpDown
            className="h-3.5 w-3.5 text-nt-ink-subtle"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        )}
      </Button>
    </th>
  );
}
