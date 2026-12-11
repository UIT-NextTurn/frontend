import { formatVnd } from './vnd';

describe('formatVnd', () => {
  it('renders a free service without a price amount', () => {
    expect(formatVnd(0)).toBe('Miễn phí');
  });

  it('formats a whole VND amount with Vietnamese thousands separators', () => {
    expect(formatVnd(150000)).toBe('150.000 đ');
    expect(formatVnd(1500000)).toBe('1.500.000 đ');
  });

  it('rounds fractional VND amounts to the nearest dong', () => {
    expect(formatVnd(150000.4)).toBe('150.000 đ');
    expect(formatVnd(150000.6)).toBe('150.001 đ');
  });

  it('returns a dash for negative or non-finite input', () => {
    expect(formatVnd(-1)).toBe('—');
    expect(formatVnd(Number.NaN)).toBe('—');
    expect(formatVnd(Number.POSITIVE_INFINITY)).toBe('—');
  });
});
