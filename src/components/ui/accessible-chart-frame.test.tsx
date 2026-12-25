import { fireEvent, render, screen, within } from '@testing-library/react';

import { AccessibleChartFrame } from '@/components/ui/accessible-chart-frame';

describe('AccessibleChartFrame', () => {
  const columns = [
    { key: 'hour', label: 'Giờ' },
    { key: 'tickets', label: 'Số vé', align: 'right' as const },
  ];

  const rows = [
    { key: '08', cells: ['08:00', 12] },
    { key: '09', cells: ['09:00', 25] },
  ];

  it('renders title, aria-describedby summary, visually-hidden table by default, and toggles table visibility while hiding SVG from AT', () => {
    render(
      <AccessibleChartFrame
        title="Lưu lượng theo giờ"
        summary="Cao điểm lúc 09:00 với 25 vé."
        columns={columns}
        rows={rows}
      >
        {({ isTableExpanded, summaryId }) => (
          <svg
            data-testid="sample-svg"
            role="img"
            aria-label="Lưu lượng theo giờ"
            aria-describedby={isTableExpanded ? undefined : summaryId}
            aria-hidden={isTableExpanded || undefined}
          />
        )}
      </AccessibleChartFrame>
    );

    const figure = screen.getByRole('group', { name: 'Lưu lượng theo giờ' });
    const summaryId = figure.getAttribute('aria-describedby');
    expect(summaryId).toBeTruthy();
    expect(document.getElementById(summaryId!)).toHaveTextContent('Cao điểm lúc 09:00 với 25 vé.');

    const svg = screen.getByTestId('sample-svg');
    expect(svg).not.toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('aria-describedby', summaryId!);

    const toggleButton = screen.getByRole('button', { name: 'Xem bảng dữ liệu' });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    const tableContainerId = toggleButton.getAttribute('aria-controls');
    expect(tableContainerId).toBeTruthy();

    const tableContainer = document.getElementById(tableContainerId!)!;
    expect(tableContainer).toHaveClass('sr-only');
    expect(tableContainer).not.toHaveAttribute('tabindex');
    expect(tableContainer).not.toHaveAttribute('role');
    expect(tableContainer).not.toHaveAttribute('aria-label');

    const table = within(tableContainer).getByRole('table', {
      name: 'Bảng dữ liệu: Lưu lượng theo giờ',
    });
    const headers = within(table).getAllByRole('columnheader');
    expect(headers).toHaveLength(2);
    expect(headers[0]).toHaveAttribute('scope', 'col');
    expect(headers[1]).toHaveAttribute('scope', 'col');
    expect(within(table).getByText('09:00')).toBeInTheDocument();
    expect(within(table).getByText('25')).toBeInTheDocument();

    // Expand table view
    fireEvent.click(toggleButton);

    expect(toggleButton).toHaveTextContent('Ẩn bảng dữ liệu');
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
    expect(tableContainer).not.toHaveClass('sr-only');
    expect(tableContainer).toHaveAttribute('tabindex', '0');
    expect(tableContainer).toHaveAttribute('role', 'region');
    expect(tableContainer).toHaveAttribute('aria-label', 'Bảng dữ liệu: Lưu lượng theo giờ');
    expect(tableContainer).toHaveClass(
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-nt-focus-ring'
    );
    expect(svg).toHaveAttribute('aria-hidden', 'true');

    // Collapse back
    fireEvent.click(toggleButton);
    expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
    expect(tableContainer).toHaveClass('sr-only');
    expect(tableContainer).not.toHaveAttribute('tabindex');
    expect(tableContainer).not.toHaveAttribute('role');
    expect(tableContainer).not.toHaveAttribute('aria-label');
    expect(svg).not.toHaveAttribute('aria-hidden', 'true');
  });

  it('generates unique DOM IDs across multiple chart frames rendered on the same page', () => {
    render(
      <>
        <AccessibleChartFrame title="Biểu đồ A" summary="Tóm tắt A" columns={columns} rows={rows}>
          <svg data-testid="svg-a" />
        </AccessibleChartFrame>
        <AccessibleChartFrame title="Biểu đồ B" summary="Tóm tắt B" columns={columns} rows={rows}>
          <svg data-testid="svg-b" />
        </AccessibleChartFrame>
      </>
    );

    const buttons = screen.getAllByRole('button', { name: 'Xem bảng dữ liệu' });
    expect(buttons).toHaveLength(2);
    const controlsA = buttons[0].getAttribute('aria-controls');
    const controlsB = buttons[1].getAttribute('aria-controls');
    expect(controlsA).toBeTruthy();
    expect(controlsB).toBeTruthy();
    expect(controlsA).not.toBe(controlsB);

    const groups = screen.getAllByRole('group');
    expect(groups[0].getAttribute('aria-labelledby')).not.toBe(
      groups[1].getAttribute('aria-labelledby')
    );
    expect(groups[0].getAttribute('aria-describedby')).not.toBe(
      groups[1].getAttribute('aria-describedby')
    );
  });
});
