import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

function assertNoDanglingAriaControls(): void {
  const tabs = screen.getAllByRole('tab');
  for (const tab of tabs) {
    const controlsId = tab.getAttribute('aria-controls');
    if (tab.getAttribute('aria-selected') === 'true') {
      expect(controlsId).toBeTruthy();
      const panel = document.getElementById(controlsId!);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute('role', 'tabpanel');
      expect(panel).toHaveAttribute('aria-labelledby', tab.id);
    } else {
      expect(controlsId).toBeNull();
    }
  }
}

describe('Tabs', () => {
  it('supports roving tabIndex, arrow/Home/End navigation, and valid tabpanel wiring without dangling aria-controls', async () => {
    const user = userEvent.setup();

    render(
      <Tabs defaultValue="first">
        <TabsList aria-label="Sample tabs">
          <TabsTrigger value="first">First</TabsTrigger>
          <TabsTrigger value="second" disabled>
            Second
          </TabsTrigger>
          <TabsTrigger value="third">Third</TabsTrigger>
          <TabsTrigger value="fourth">Fourth</TabsTrigger>
        </TabsList>
        <TabsContent value="first">First panel</TabsContent>
        <TabsContent value="second">Second panel</TabsContent>
        <TabsContent value="third">Third panel</TabsContent>
        <TabsContent value="fourth">Fourth panel</TabsContent>
      </Tabs>
    );

    const first = screen.getByRole('tab', { name: 'First' });
    const third = screen.getByRole('tab', { name: 'Third' });
    const fourth = screen.getByRole('tab', { name: 'Fourth' });

    await user.tab();
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('tabindex', '0');
    expect(third).toHaveAttribute('tabindex', '-1');
    expect(fourth).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('First panel');
    assertNoDanglingAriaControls();

    // Skips disabled "Second" tab
    await user.keyboard('{ArrowRight}');
    expect(third).toHaveFocus();
    expect(third).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Third panel');
    assertNoDanglingAriaControls();

    // End jumps to last enabled tab
    await user.keyboard('{End}');
    expect(fourth).toHaveFocus();
    expect(fourth).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Fourth panel');
    assertNoDanglingAriaControls();

    // Home jumps back to first enabled tab
    await user.keyboard('{Home}');
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('First panel');
    assertNoDanglingAriaControls();
  });

  it('supports manual activationMode so arrow keys move focus without activating until Enter', async () => {
    const user = userEvent.setup();
    const onValueChange = jest.fn();

    render(
      <Tabs defaultValue="one" activationMode="manual" onValueChange={onValueChange}>
        <TabsList aria-label="Manual tabs">
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
          <TabsTrigger value="three">Three</TabsTrigger>
        </TabsList>
        <TabsContent value="one">Panel one</TabsContent>
        <TabsContent value="two">Panel two</TabsContent>
        <TabsContent value="three">Panel three</TabsContent>
      </Tabs>
    );

    const one = screen.getByRole('tab', { name: 'One' });
    const two = screen.getByRole('tab', { name: 'Two' });

    await user.tab();
    expect(one).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(two).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel one');
    assertNoDanglingAriaControls();

    await user.keyboard('{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('two');
    expect(two).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Panel two');
    assertNoDanglingAriaControls();
  });

  it('allows label wrapping on narrow viewports while staying single-line from sm and keeping 44px touch height', () => {
    render(
      <Tabs defaultValue="appointment">
        <TabsList aria-label="Responsive tabs">
          <TabsTrigger value="appointment">Tôi đã đặt lịch hẹn</TabsTrigger>
          <TabsTrigger value="walkin">Lấy số vãng lai</TabsTrigger>
        </TabsList>
        <TabsContent value="appointment">Appointment panel</TabsContent>
        <TabsContent value="walkin">Walk-in panel</TabsContent>
      </Tabs>
    );

    const tabs = screen.getAllByRole('tab');
    for (const tab of tabs) {
      const classes = tab.className.split(/\s+/);
      expect(classes).toContain('whitespace-normal');
      expect(classes).toContain('text-center');
      expect(classes).toContain('sm:whitespace-nowrap');
      expect(classes).toContain('min-h-[44px]');
      expect(classes).not.toContain('whitespace-nowrap');
    }
  });

  it('applies high-contrast segmented borders when variant="segmented" and leaves unstyled default clean', () => {
    const { rerender } = render(
      <Tabs defaultValue="appointment">
        <TabsList aria-label="Unstyled tabs">
          <TabsTrigger value="appointment">Lịch hẹn</TabsTrigger>
          <TabsTrigger value="walkin">Vãng lai</TabsTrigger>
        </TabsList>
        <TabsContent value="appointment">Appointment panel</TabsContent>
        <TabsContent value="walkin">Walk-in panel</TabsContent>
      </Tabs>
    );

    const unstyledList = screen.getByRole('tablist', { name: 'Unstyled tabs' });
    const unstyledTab = screen.getByRole('tab', { name: 'Lịch hẹn' });
    expect(unstyledList.className).not.toContain('border-nt-rule-strong');
    expect(unstyledList.className).not.toContain('bg-nt-well');
    expect(unstyledTab.className).not.toContain('data-[state=active]:border-nt-rule-strong');

    rerender(
      <Tabs defaultValue="appointment">
        <TabsList variant="segmented" aria-label="Segmented tabs">
          <TabsTrigger variant="segmented" value="appointment">
            Lịch hẹn
          </TabsTrigger>
          <TabsTrigger variant="segmented" value="walkin">
            Vãng lai
          </TabsTrigger>
        </TabsList>
        <TabsContent value="appointment">Appointment panel</TabsContent>
        <TabsContent value="walkin">Walk-in panel</TabsContent>
      </Tabs>
    );

    const segmentedList = screen.getByRole('tablist', { name: 'Segmented tabs' });
    expect(segmentedList.className).toContain('border');
    expect(segmentedList.className).toContain('border-nt-rule-strong');
    expect(segmentedList.className).toContain('bg-nt-well');
    expect(segmentedList.className).toContain('p-1');

    const segmentedTabs = screen.getAllByRole('tab');
    for (const tab of segmentedTabs) {
      expect(tab.className).toContain('border-transparent');
      expect(tab.className).toContain('data-[state=active]:border-nt-rule-strong');
      expect(tab.className).toContain('data-[state=active]:bg-nt-surface');
      expect(tab.className).toContain('data-[state=active]:text-nt-ink');
      expect(tab.className).toContain('data-[state=active]:shadow-xs');
      expect(tab.className).toContain('data-[state=active]:forced-colors:border-2');
    }
  });
});
