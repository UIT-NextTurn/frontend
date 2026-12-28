import { render, screen } from '@testing-library/react';

import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneFooter,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from './architectural-pane';

describe('ArchitecturalPane', () => {
  it('renders a flat framed pane with structural rules and pane headings', () => {
    render(
      <ArchitecturalPane data-testid="pane">
        <ArchitecturalPaneHeader>
          <ArchitecturalPaneTitle>Điều phối hàng đợi</ArchitecturalPaneTitle>
          <ArchitecturalPaneDescription>Ca làm việc buổi sáng</ArchitecturalPaneDescription>
        </ArchitecturalPaneHeader>
        <ArchitecturalPaneContent>Nội dung bảng điều phối</ArchitecturalPaneContent>
        <ArchitecturalPaneFooter>Đồng bộ lúc 09:42</ArchitecturalPaneFooter>
      </ArchitecturalPane>
    );

    const pane = screen.getByTestId('pane');
    expect(pane.className).toContain('rounded-nt-pane');
    expect(pane.className).toContain('border-nt-rule');
    expect(pane.className).toContain('bg-nt-surface');
    expect(pane.className).toContain('shadow-none');

    expect(screen.getByText('Điều phối hàng đợi').className).toContain('text-nt-ink');
    expect(screen.getByText('Ca làm việc buổi sáng').className).toContain('text-nt-ink-muted');
    expect(screen.getByText('Ca làm việc buổi sáng').className).toContain('text-sm');
    expect(screen.getByText('Nội dung bảng điều phối')).toBeInTheDocument();
    expect(screen.getByText('Đồng bộ lúc 09:42')).toBeInTheDocument();

    expect(screen.getByText('Đồng bộ lúc 09:42').closest('div')?.className).toContain(
      'border-nt-rule'
    );
  });

  it('merges className overrides and forwards standard div props', () => {
    render(
      <ArchitecturalPane
        id="reception-pane"
        role="region"
        aria-label="Thông tin điểm tiếp nhận"
        data-testid="pane"
        className="bg-nt-well print:hidden"
      />
    );

    const pane = screen.getByTestId('pane');
    expect(pane).toHaveAttribute('id', 'reception-pane');
    expect(pane).toHaveAttribute('role', 'region');
    expect(pane).toHaveAttribute('aria-label', 'Thông tin điểm tiếp nhận');
    expect(pane.className).toContain('bg-nt-well');
    expect(pane.className).not.toContain('bg-nt-surface');
    expect(pane.className).toContain('print:hidden');
    expect(pane.className).toContain('rounded-nt-pane');
    expect(pane.className).toContain('shadow-none');
  });
});
