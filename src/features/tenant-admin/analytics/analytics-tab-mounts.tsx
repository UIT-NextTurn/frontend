'use client';

/**
 * Mount point for Tab 2 (`Hiệu suất dịch vụ và nhân sự`).
 * Ticket 03 replaces this placeholder with the Service performance and staff
 * leaderboard implementation while reusing the shared toolbar outside it.
 */
export function PerformanceTabMount() {
  return (
    <section
      data-testid="performance-tab-mount"
      aria-label="Hiệu suất dịch vụ và nhân sự"
      className="rounded-nt-pane border border-dashed border-nt-rule bg-nt-surface p-5"
    >
      <h2 className="text-base font-semibold text-nt-ink">Hiệu suất dịch vụ và nhân sự</h2>
      <p className="mt-1 text-sm text-nt-ink-muted">
        Dữ liệu hiệu suất dịch vụ và nhân sự sẽ được hiển thị tại đây.
      </p>
    </section>
  );
}

/**
 * Mount point for Tab 3 (`Xu hướng hài lòng`).
 * Ticket 03 plugs the CSAT trend and rating distribution panels in here.
 */
export function FeedbackTabMount() {
  return (
    <section
      data-testid="feedback-tab-mount"
      aria-label="Xu hướng hài lòng"
      className="rounded-nt-pane border border-dashed border-nt-rule bg-nt-surface p-5"
    >
      <h2 className="text-base font-semibold text-nt-ink">Xu hướng hài lòng</h2>
      <p className="mt-1 text-sm text-nt-ink-muted">
        Dữ liệu xu hướng hài lòng của khách hàng sẽ được hiển thị tại đây.
      </p>
    </section>
  );
}
