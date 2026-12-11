const vndFormatter = new Intl.NumberFormat('vi-VN', {
  maximumFractionDigits: 0,
});

/**
 * Formats a VND amount for Customer-facing service cards. Zero renders as a
 * free Service; invalid or negative amounts render an explicit dash instead of
 * a misleading price.
 */
export function formatVnd(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) {
    return '—';
  }

  if (amount === 0) {
    return 'Miễn phí';
  }

  return `${vndFormatter.format(amount)} đ`;
}
