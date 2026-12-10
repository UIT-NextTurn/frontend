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

  it('reserves floating shadows and recessed surfaces for intentional elevations', () => {
    const { rerender } = render(
      <ArchitecturalPane data-testid="pane" elevation="modal" surface="well" />
    );

    const pane = screen.getByTestId('pane');
    expect(pane.className).toContain('shadow-nt-modal');
    expect(pane.className).toContain('bg-nt-well');

    rerender(<ArchitecturalPane data-testid="pane" elevation="calling" />);
    expect(screen.getByTestId('pane').className).toContain('shadow-nt-calling');

    rerender(<ArchitecturalPane data-testid="pane" elevation="popover" />);
    expect(screen.getByTestId('pane').className).toContain('shadow-nt-popover');
  });
});
