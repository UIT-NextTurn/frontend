import { fireEvent, render, screen } from '@testing-library/react';

import {
  DataTable,
  DataTableCaption,
  DataTableHead,
  DataTableRowHead,
  DataTableSortableHead,
  toAriaSort,
} from '@/components/ui/data-table';

describe('DataTable semantic helpers', () => {
  it('maps sort directions to valid ARIA aria-sort values', () => {
    expect(toAriaSort('asc')).toBe('ascending');
    expect(toAriaSort('desc')).toBe('descending');
    expect(toAriaSort('none')).toBe('none');
    expect(toAriaSort(undefined)).toBeUndefined();
    expect(toAriaSort(null)).toBeUndefined();
  });

  it('renders caption, th scope="col", and accurate aria-sort states on sortable headers', () => {
    const onSortCode = jest.fn();
    const onSortName = jest.fn();
    const onSortPrice = jest.fn();

    render(
      <DataTable>
        <DataTableCaption>Danh mục dịch vụ</DataTableCaption>
        <thead>
          <tr>
            <DataTableSortableHead label="Mã dịch vụ" sortDirection="asc" onSort={onSortCode} />
            <DataTableSortableHead label="Tên dịch vụ" sortDirection="desc" onSort={onSortName} />
            <DataTableSortableHead
              label="Đơn giá"
              align="right"
              sortDirection="none"
              onSort={onSortPrice}
            />
            <DataTableHead className="text-right">Thao tác</DataTableHead>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>SVC-01</td>
            <td>Khám tổng quát</td>
            <td>200.000 đ</td>
            <td>Sửa</td>
          </tr>
        </tbody>
      </DataTable>
    );

    const table = screen.getByRole('table', { name: 'Danh mục dịch vụ' });
    expect(table).toBeInTheDocument();
    expect(table.querySelector('caption')).toHaveTextContent('Danh mục dịch vụ');

    const headers = screen.getAllByRole('columnheader');
    expect(headers).toHaveLength(4);
    for (const header of headers) {
      expect(header).toHaveAttribute('scope', 'col');
    }

    expect(headers[0]).toHaveAttribute('aria-sort', 'ascending');
    expect(headers[1]).toHaveAttribute('aria-sort', 'descending');
    expect(headers[2]).toHaveAttribute('aria-sort', 'none');
    expect(headers[3]).not.toHaveAttribute('aria-sort');

    fireEvent.click(screen.getByRole('button', { name: 'Mã dịch vụ' }));
    expect(onSortCode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Đơn giá' }));
    expect(onSortPrice).toHaveBeenCalledTimes(1);
  });

  it('renders DataTableRowHead as th scope="row" with left-aligned normal-weight defaults', () => {
    render(
      <DataTable>
        <DataTableCaption>Lịch ca</DataTableCaption>
        <tbody>
          <tr>
            <DataTableRowHead>Bác sĩ Lan</DataTableRowHead>
            <td>08:00–10:00</td>
          </tr>
          <tr>
            <DataTableRowHead scope="rowgroup" className="px-3">
              Nhóm sáng
            </DataTableRowHead>
            <td>10:00–12:00</td>
          </tr>
        </tbody>
      </DataTable>
    );

    const rowHeaders = screen.getAllByRole('rowheader');
    expect(rowHeaders).toHaveLength(2);
    expect(rowHeaders[0].tagName).toBe('TH');
    expect(rowHeaders[0]).toHaveAttribute('scope', 'row');
    expect(rowHeaders[0]).toHaveClass('text-left', 'font-normal');
    expect(rowHeaders[1]).toHaveAttribute('scope', 'rowgroup');
    expect(rowHeaders[1]).toHaveClass('px-3', 'text-left', 'font-normal');
  });
});
