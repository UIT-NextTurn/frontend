import { render } from '@testing-library/react';

import { useUnsavedChangesWarning } from './use-unsaved-changes-warning';

function Harness({ isDirty }: { isDirty: boolean }) {
  useUnsavedChangesWarning(isDirty);
  return null;
}

describe('useUnsavedChangesWarning', () => {
  it('registers beforeunload warning only while isDirty is true and cleans up on change or unmount', () => {
    const { rerender, unmount } = render(<Harness isDirty={false} />);

    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    rerender(<Harness isDirty={true} />);
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);

    rerender(<Harness isDirty={false} />);
    const resetEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(resetEvent);
    expect(resetEvent.defaultPrevented).toBe(false);

    rerender(<Harness isDirty={true} />);
    unmount();
    const unmountedEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unmountedEvent);
    expect(unmountedEvent.defaultPrevented).toBe(false);
  });
});
