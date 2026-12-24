import { act, fireEvent, render, screen } from '@testing-library/react';

import { LiveAnnouncerProvider, useLiveAnnouncer } from './live-announcer';

function AnnouncerHarness() {
  const { announce, clear } = useLiveAnnouncer();

  return (
    <div>
      <button type="button" onClick={() => announce('Đã sao chép liên kết.')}>
        Announce Polite
      </button>
      <button type="button" onClick={() => announce('Thông báo thứ nhất.')}>
        Polite First
      </button>
      <button type="button" onClick={() => announce('Thông báo thứ hai.')}>
        Polite Second
      </button>
      <button type="button" onClick={() => announce('Cảnh báo khẩn cấp.', 'assertive')}>
        Announce Assertive
      </button>
      <button type="button" onClick={() => clear()}>
        Clear All
      </button>
    </div>
  );
}

describe('LiveAnnouncerProvider', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('mounts persistent off-screen polite and assertive live regions once', () => {
    render(
      <LiveAnnouncerProvider>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>
    );

    const politeRegion = screen.getByRole('status');
    const assertiveRegion = screen.getByRole('alert');

    expect(politeRegion).toHaveAttribute('aria-live', 'polite');
    expect(politeRegion).toHaveAttribute('aria-atomic', 'true');
    expect(politeRegion.className).toContain('sr-only');
    expect(politeRegion).toHaveTextContent('');

    expect(assertiveRegion).toHaveAttribute('aria-live', 'assertive');
    expect(assertiveRegion).toHaveAttribute('aria-atomic', 'true');
    expect(assertiveRegion.className).toContain('sr-only');
    expect(assertiveRegion).toHaveTextContent('');
  });

  it('mutates DOM text on consecutive identical announcements so VoiceOver re-announces them', () => {
    render(
      <LiveAnnouncerProvider politeQueueDelayMs={100}>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>
    );

    const politeRegion = screen.getByRole('status');
    const trigger = screen.getByRole('button', { name: 'Announce Polite' });

    fireEvent.click(trigger);
    const firstText = politeRegion.textContent;
    expect(firstText).toBe('Đã sao chép liên kết.');

    act(() => {
      jest.advanceTimersByTime(100);
    });

    fireEvent.click(trigger);
    const secondText = politeRegion.textContent;
    expect(secondText).not.toBe(firstText);
    expect(secondText).toContain('Đã sao chép liên kết.');

    act(() => {
      jest.advanceTimersByTime(100);
    });

    fireEvent.click(trigger);
    expect(politeRegion.textContent).toBe('Đã sao chép liên kết.');

    // Also verify assertive repeat-message alternation
    const assertiveRegion = screen.getByRole('alert');
    const assertiveTrigger = screen.getByRole('button', { name: 'Announce Assertive' });
    fireEvent.click(assertiveTrigger);
    const firstAssertive = assertiveRegion.textContent;
    expect(firstAssertive).toBe('Cảnh báo khẩn cấp.');

    fireEvent.click(assertiveTrigger);
    expect(assertiveRegion.textContent).not.toBe(firstAssertive);
    expect(assertiveRegion.textContent).toContain('Cảnh báo khẩn cấp.');
  });

  it('queues simultaneous polite messages and drains them sequentially without dropping', () => {
    render(
      <LiveAnnouncerProvider politeQueueDelayMs={200}>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>
    );

    const politeRegion = screen.getByRole('status');

    fireEvent.click(screen.getByRole('button', { name: 'Polite First' }));
    fireEvent.click(screen.getByRole('button', { name: 'Polite Second' }));

    expect(politeRegion).toHaveTextContent('Thông báo thứ nhất.');

    act(() => {
      jest.advanceTimersByTime(200);
    });

    expect(politeRegion).toHaveTextContent('Thông báo thứ hai.');
  });

  it('clears regions and safely falls back to a no-op outside provider', () => {
    render(
      <LiveAnnouncerProvider>
        <AnnouncerHarness />
      </LiveAnnouncerProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Announce Polite' }));
    fireEvent.click(screen.getByRole('button', { name: 'Announce Assertive' }));
    expect(screen.getByRole('status')).toHaveTextContent('Đã sao chép liên kết.');
    expect(screen.getByRole('alert')).toHaveTextContent('Cảnh báo khẩn cấp.');

    fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    expect(screen.getByRole('status')).toHaveTextContent('');
    expect(screen.getByRole('alert')).toHaveTextContent('');
  });

  it('does not throw when useLiveAnnouncer is called outside LiveAnnouncerProvider', () => {
    render(<AnnouncerHarness />);
    expect(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Announce Polite' }));
      fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
    }).not.toThrow();
  });
});
