'use client';

import * as TabsPrimitive from '@radix-ui/react-tabs';
import { createContext, useContext, useState, type ComponentProps } from 'react';

import { cn } from '@/lib/utils';

interface TabsActiveContextValue {
  activeValue: string | undefined;
}

const TabsActiveContext = createContext<TabsActiveContextValue | null>(null);

export type TabsProps = ComponentProps<typeof TabsPrimitive.Root>;

/**
 * Accessible Tabs primitive wrapping `@radix-ui/react-tabs`.
 * Provides automatic ID wiring, roving `tabIndex`, arrow-key and `Home`/`End`
 * navigation, valid `tabpanel` semantics, and omits `aria-controls` on inactive
 * triggers whose panels are unmounted so assistive technologies never encounter
 * dangling ID references.
 */
export function Tabs({ value, defaultValue, onValueChange, className, ...props }: TabsProps) {
  const [uncontrolledValue, setUncontrolledValue] = useState<string | undefined>(defaultValue);
  const isControlled = value !== undefined;
  const activeValue = isControlled ? value : uncontrolledValue;

  const handleValueChange = (nextValue: string) => {
    if (!isControlled) {
      setUncontrolledValue(nextValue);
    }
    onValueChange?.(nextValue);
  };

  return (
    <TabsActiveContext.Provider value={{ activeValue }}>
      <TabsPrimitive.Root
        value={value}
        defaultValue={defaultValue}
        onValueChange={handleValueChange}
        className={cn(className)}
        {...props}
      />
    </TabsActiveContext.Provider>
  );
}

export type TabsListProps = ComponentProps<typeof TabsPrimitive.List>;

export function TabsList({ className, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List className={cn('inline-flex items-center gap-1', className)} {...props} />
  );
}

export type TabsTriggerProps = ComponentProps<typeof TabsPrimitive.Trigger>;

export function TabsTrigger({
  className,
  value,
  'aria-controls': ariaControls,
  ...props
}: TabsTriggerProps) {
  const tabsContext = useContext(TabsActiveContext);
  const isActive = tabsContext ? tabsContext.activeValue === value : true;

  // Radix unmounts inactive Tabs.Content panels by default, so omit
  // aria-controls on inactive triggers unless the caller explicitly provides one.
  const ariaControlsProp =
    ariaControls !== undefined
      ? { 'aria-controls': ariaControls }
      : isActive
        ? {}
        : { 'aria-controls': undefined };

  return (
    <TabsPrimitive.Trigger
      value={value}
      className={cn(
        'inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-nt-control px-3 py-2 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none forced-colors:outline-1',
        className
      )}
      {...ariaControlsProp}
      {...props}
    />
  );
}

export type TabsContentProps = ComponentProps<typeof TabsPrimitive.Content>;

export function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <TabsPrimitive.Content
      className={cn(
        'focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-nt-brand/20',
        className
      )}
      {...props}
    />
  );
}
