import type { FeedbackForm } from '@/features/feedback/feedback.schema';

export interface FeedbackTicketSummaryProps {
  form: FeedbackForm;
}

/**
 * Read-only Queue Ticket context for Customer Feedback. The Service Point name
 * is a display-only dispatch outcome: the Customer cannot change it from here.
 */
export function FeedbackTicketSummary({ form }: FeedbackTicketSummaryProps) {
  return (
    <section
      aria-label="Thông tin lượt phục vụ"
      className="rounded-nt-pane border border-nt-rule bg-nt-well px-4 py-3"
    >
      <p className="text-xs font-medium text-nt-ink-muted">Phiếu phục vụ</p>
      <p className="font-mono text-lg font-semibold text-nt-ink font-tabular">{form.ticketCode}</p>

      <dl className="mt-3 space-y-1 text-sm">
        {form.serviceName ? (
          <div className="flex justify-between gap-3">
            <dt className="text-nt-ink-muted">Dịch vụ</dt>
            <dd className="text-right font-medium text-nt-ink">{form.serviceName}</dd>
          </div>
        ) : null}
        {form.providerName ? (
          <div className="flex justify-between gap-3">
            <dt className="text-nt-ink-muted">Điểm phục vụ</dt>
            <dd className="text-right font-medium text-nt-ink">{form.providerName}</dd>
          </div>
        ) : null}
      </dl>
    </section>
  );
}
