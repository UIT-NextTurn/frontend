import { render, screen } from '@testing-library/react';

import {
  BoardSkeleton,
  CardListSkeleton,
  FormPaneSkeleton,
  KpiGridSkeleton,
  Skeleton,
  TableSkeleton,
} from './skeleton';

describe('Skeleton primitives and composites', () => {
  it('renders base Skeleton with Civic Porcelain tokens, motion-safe pulse, and aria-hidden', () => {
    const { container } = render(<Skeleton className="h-10 w-40" />);
    const block = container.firstElementChild;

    expect(block).toHaveAttribute('aria-hidden', 'true');
    expect(block?.className).toContain('bg-nt-well');
    expect(block?.className).toContain('rounded-nt-control');
    expect(block?.className).toContain('motion-safe:animate-pulse');
    expect(block?.className).toContain('h-10');
  });

  it('renders CardListSkeleton with status semantics, Vietnamese label, and decorative blocks', () => {
    const { container } = render(
      <CardListSkeleton
        count={4}
        columns={3}
        surface="customer"
        label="Đang tải danh sách khung giờ trống..."
      />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải danh sách khung giờ trống...');
    expect(status.className).toContain('rounded-nt-pane');
    expect(status.className).toContain('bg-nt-customer-card');

    const pulsingBlocks = container.querySelectorAll('[aria-hidden="true"].bg-nt-well');
    expect(pulsingBlocks).toHaveLength(4);
    pulsingBlocks.forEach((block) => {
      expect(block.className).toContain('motion-safe:animate-pulse');
      expect(block.className).toContain('rounded-nt-control');
    });
  });

  it('renders TableSkeleton in standalone and bare tbody modes', () => {
    const { container, rerender } = render(
      <TableSkeleton
        rows={3}
        columns={5}
        surface="platform"
        label="Đang tải bảng giám sát hạn ngạch..."
      />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải bảng giám sát hạn ngạch...');
    expect(status.className).toContain('rounded-nt-pane');
    expect(status.className).toContain('bg-nt-platform-surface');
    // 1 header row (5 cells) + 3 body rows (15 cells) = 20 skeleton blocks
    expect(container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse')).toHaveLength(20);

    rerender(
      <TableSkeleton
        rows={4}
        columns={6}
        showHeader={false}
        surface="bare"
        label="Đang tải danh sách nhân sự…"
      />
    );

    const bareStatus = screen.getByRole('status');
    expect(bareStatus).toHaveTextContent('Đang tải danh sách nhân sự…');
    expect(bareStatus.className).not.toContain('bg-nt-surface');
    // 4 body rows * 6 columns = 24 skeleton blocks
    expect(container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse')).toHaveLength(24);
  });

  it('renders KpiGridSkeleton with hairline divider layout and status label', () => {
    const { container } = render(
      <KpiGridSkeleton count={4} columns={4} label="Đang tải dữ liệu tổng quan vận hành…" />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải dữ liệu tổng quan vận hành…');
    expect(status.className).toContain('rounded-nt-pane');
    expect(status.className).toContain('bg-nt-rule');
    // 4 cards * 3 skeleton lines each = 12 blocks
    expect(container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse')).toHaveLength(12);
  });

  it('renders BoardSkeleton with columns, cards, and optional service dock', () => {
    const { container, rerender } = render(
      <BoardSkeleton columns={3} cardsPerColumn={2} showDock label="Đang tải bảng điều phối..." />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải bảng điều phối...');
    const withDockBlocks = container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse');
    expect(withDockBlocks.length).toBeGreaterThan(20);

    rerender(
      <BoardSkeleton
        columns={3}
        cardsPerColumn={2}
        showDock={false}
        label="Đang tải bảng điều phối..."
      />
    );
    const withoutDockBlocks = container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse');
    expect(withoutDockBlocks.length).toBeLessThan(withDockBlocks.length);
  });

  it('renders FormPaneSkeleton with fields, action buttons, and decorative mode support', () => {
    const { container, rerender } = render(
      <FormPaneSkeleton
        fields={3}
        showActions
        label="Đang tải cấu hình nhà cung cấp danh tính…"
        data-testid="idp-skeleton"
      />
    );

    const status = screen.getByTestId('idp-skeleton');
    expect(status).toHaveAttribute('role', 'status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Đang tải cấu hình nhà cung cấp danh tính…');
    expect(status.className).toContain('rounded-nt-pane');
    expect(status.className).toContain('bg-nt-surface');
    // 2 heading lines + 3*2 field lines + 2 action buttons = 10 blocks
    expect(container.querySelectorAll('.bg-nt-well.motion-safe\\:animate-pulse')).toHaveLength(10);

    rerender(<FormPaneSkeleton fields={2} showActions={false} decorative />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
});
