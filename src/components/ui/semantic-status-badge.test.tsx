import { render, screen } from '@testing-library/react';

import { SemanticStatusBadge, type SemanticStatus } from './semantic-status-badge';

const CANONICAL_STATUSES: ReadonlyArray<[SemanticStatus, string]> = [
  ['WAITING', 'Đang chờ'],
  ['CALLING', 'Đang gọi'],
  ['HOLDING', 'Đang giữ chỗ'],
  ['PENDING_APPROVAL', 'Chờ phê duyệt'],
  ['WARNING', 'Cảnh báo'],
  ['SERVING', 'Đang phục vụ'],
  ['ACTIVE', 'Hoạt động'],
  ['AVAILABLE', 'Còn trống'],
  ['SUCCESS', 'Thành công'],
  ['COMPLETED', 'Hoàn thành'],
  ['NO_SHOW', 'Vắng mặt'],
  ['CANCELLED', 'Đã hủy'],
  ['SUSPENDED', 'Tạm ngưng'],
  ['REJECTED', 'Từ chối'],
  ['CRITICAL', 'Vượt ngưỡng'],
  ['FAILED', 'Thất bại'],
  ['APPOINTMENT', 'Đặt hẹn'],
  ['WALK_IN', 'Vãng lai'],
];

describe('SemanticStatusBadge', () => {
  it('renders every operational status with its canonical Vietnamese label and a paired icon', () => {
    render(
      <div>
        {CANONICAL_STATUSES.map(([status]) => (
          <SemanticStatusBadge key={status} status={status} />
        ))}
      </div>
    );

    for (const [status, label] of CANONICAL_STATUSES) {
      const text = screen.getByText(label);
      const badge = text.closest('[data-status]');
      expect(badge).toHaveAttribute('data-status', status);
      expect(badge?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('applies the semantic tone tokens for each status group', () => {
    const { container } = render(
      <div>
        <SemanticStatusBadge status="WAITING" />
        <SemanticStatusBadge status="CALLING" />
        <SemanticStatusBadge status="SERVING" />
        <SemanticStatusBadge status="COMPLETED" />
        <SemanticStatusBadge status="NO_SHOW" />
        <SemanticStatusBadge status="APPOINTMENT" />
        <SemanticStatusBadge status="WALK_IN" />
      </div>
    );

    function classesFor(status: SemanticStatus): string {
      return container.querySelector(`[data-status="${status}"]`)?.className ?? '';
    }

    expect(classesFor('WAITING')).toContain('bg-nt-well');
    expect(classesFor('WAITING')).toContain('text-nt-ink-muted');

    expect(classesFor('CALLING')).toContain('border-nt-amber-border');
    expect(classesFor('CALLING')).toContain('bg-nt-amber-wash');
    expect(classesFor('CALLING')).toContain('text-nt-amber-ink');

    expect(classesFor('SERVING')).toContain('border-nt-status-positive-border');
    expect(classesFor('SERVING')).toContain('bg-nt-status-positive-wash');
    expect(classesFor('SERVING')).toContain('text-nt-status-positive-ink');

    expect(classesFor('COMPLETED')).toContain('border-nt-moss-border');
    expect(classesFor('COMPLETED')).toContain('bg-nt-moss-wash');
    expect(classesFor('COMPLETED')).toContain('text-nt-moss-ink');
    expect(classesFor('COMPLETED')).not.toContain('opacity-85');

    expect(classesFor('NO_SHOW')).toContain('border-nt-crimson-border');
    expect(classesFor('NO_SHOW')).toContain('bg-nt-crimson-wash');
    expect(classesFor('NO_SHOW')).toContain('text-nt-crimson-ink');

    expect(classesFor('APPOINTMENT')).toContain('bg-nt-status-appointment-bg');
    expect(classesFor('APPOINTMENT')).toContain('text-nt-status-appointment-ink');

    expect(classesFor('WALK_IN')).toContain('border-nt-rule-strong');
    expect(classesFor('WALK_IN')).toContain('bg-nt-surface');
  });

  it('isolates SERVING and APPOINTMENT badges from tenant brand tokens inside scoped customer portals', () => {
    const { container } = render(
      <div data-tenant-theme="customer">
        <SemanticStatusBadge status="SERVING" />
        <SemanticStatusBadge status="APPOINTMENT" />
      </div>
    );

    const servingClasses = container.querySelector('[data-status="SERVING"]')?.className ?? '';
    const appointmentClasses =
      container.querySelector('[data-status="APPOINTMENT"]')?.className ?? '';

    for (const classList of [servingClasses, appointmentClasses]) {
      expect(classList).not.toContain('nt-brand');
      expect(classList).not.toContain('nt-tenant-brand');
    }
  });
});
