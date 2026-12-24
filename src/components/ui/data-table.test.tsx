import { fireEvent, render, screen } from '@testing-library/react';

import {
  DataTable,
  DataTableCaption,
  DataTableHead,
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
});
