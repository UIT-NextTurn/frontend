import { render, screen } from '@testing-library/react';
import Link from 'next/link';
import { createRef } from 'react';

import { readProjectSource } from '@/lib/testing/read-project-source';

import { Alert, AlertDescription, AlertTitle } from './alert';
import { Button } from './button';
import { Calendar } from './calendar';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card';
import { Input } from './input';
import { Label } from './label';
import { RadioCardGroup, RadioCardItem, RadioGroup, RadioGroupItem } from './radio-card-group';
import { Select } from './select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';
import { Textarea } from './textarea';

describe('UI primitives', () => {
  it('renders accessible Button with >= 44px touch-target classes, solid focus-visible outlines, and supports asChild', () => {
    render(
      <>
        <Button size="lg">Tiếp tục</Button>
        <Button asChild variant="secondary">
          <Link href="/login">Quay lại</Link>
        </Button>
        <Button variant="platform">Quản trị nền tảng</Button>
        <Button variant="destructive">Xóa</Button>
        <Button variant="ghost" focusTone="inverse">
          Đăng xuất
        </Button>
      </>
    );

    const primaryButton = screen.getByRole('button', { name: 'Tiếp tục' });
    expect(primaryButton.className).toContain('min-h-[48px]');
    expect(primaryButton.className).toContain('focus-visible:outline-2');
    expect(primaryButton.className).toContain('focus-visible:outline-offset-2');
    expect(primaryButton.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(primaryButton.className).not.toContain('focus-visible:outline-none');
    expect(primaryButton.className).not.toContain('focus-visible:ring-');
    expect(primaryButton.className).toContain('bg-nt-brand');
    expect(primaryButton.className).toContain('text-nt-brand-foreground');
    expect(primaryButton.className).not.toContain('text-nt-on-brand');
    expect(primaryButton.className).toContain('rounded-nt-control');

    const linkButton = screen.getByRole('link', { name: 'Quay lại' });
    expect(linkButton).toHaveAttribute('href', '/login');
    expect(linkButton.className).toContain('min-h-[44px]');
    expect(linkButton.className).toContain('min-w-6');
    expect(linkButton.className).toContain('border-nt-rule-strong');
    expect(linkButton.className).toContain('bg-nt-surface');
    expect(linkButton.className).toContain('focus-visible:outline-nt-focus-ring');

    const platformButton = screen.getByRole('button', { name: 'Quản trị nền tảng' });
    expect(platformButton.className).toContain('text-nt-on-brand');
    expect(platformButton.className).toContain('focus-visible:outline-nt-focus-ring-platform');

    const destructiveButton = screen.getByRole('button', { name: 'Xóa' });
    expect(destructiveButton.className).toContain('text-nt-on-brand');
    expect(destructiveButton.className).toContain('focus-visible:outline-nt-focus-ring-danger');

    const inverseRailButton = screen.getByRole('button', { name: 'Đăng xuất' });
    expect(inverseRailButton.className).toContain('focus-visible:outline-2');
    expect(inverseRailButton.className).toContain('focus-visible:outline-offset-2');
    expect(inverseRailButton.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
    expect(inverseRailButton.className).not.toContain('focus-visible:outline-nt-focus-ring ');
  });

  it('supports compact xs Button size with WCAG 2.2 minimum 24x24px target classes', () => {
    render(
      <Button size="xs" variant="ghost">
        Đóng
      </Button>
    );

    const compactButton = screen.getByRole('button', { name: 'Đóng' });
    expect(compactButton.className).toContain('min-h-6');
    expect(compactButton.className).toContain('min-w-6');
  });

  it('renders warning-wash and danger-wash Button variants with >= 3:1 ink borders and solid focus outlines', () => {
    render(
      <>
        <Button variant="warning-wash">Gọi lại</Button>
        <Button variant="danger-wash">Chỉ xem đánh giá tiêu cực</Button>
      </>
    );

    const warningButton = screen.getByRole('button', { name: 'Gọi lại' });
    expect(warningButton.className).toContain('border-nt-amber-ink');
    expect(warningButton.className).toContain('bg-nt-amber-wash');
    expect(warningButton.className).toContain('text-nt-amber-ink');
    expect(warningButton.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(warningButton.className).toContain('forced-colors:border-2');
    expect(warningButton.className).not.toContain('border-nt-amber-border');

    const dangerButton = screen.getByRole('button', { name: 'Chỉ xem đánh giá tiêu cực' });
    expect(dangerButton.className).toContain('border-nt-crimson-ink');
    expect(dangerButton.className).toContain('bg-nt-crimson-wash');
    expect(dangerButton.className).toContain('text-nt-crimson-ink');
    expect(dangerButton.className).toContain('focus-visible:outline-nt-focus-ring-danger');
    expect(dangerButton.className).toContain('forced-colors:border-2');
    expect(dangerButton.className).not.toContain('border-nt-crimson-border');
  });

  it('associates Label with Input and forwards ref + invalid state + solid focus-visible outline', () => {
    const inputRef = createRef<HTMLInputElement>();

    render(
      <div>
        <Label htmlFor="tenant-code">Mã cơ sở</Label>
        <Input id="tenant-code" ref={inputRef} aria-invalid="true" placeholder="pk-alpha" />
      </div>
    );

    const input = screen.getByLabelText('Mã cơ sở');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.className).toContain('min-h-[48px]');
    expect(input.className).toContain('rounded-nt-control');
    expect(input.className).toContain('border-nt-rule-strong');
    expect(input.className).toContain('bg-nt-surface');
    expect(input.className).toContain('placeholder:text-nt-ink-subtle');
    expect(input.className).toContain('focus-visible:outline-2');
    expect(input.className).toContain('focus-visible:outline-offset-2');
    expect(input.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(input.className).toContain(
      'aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger'
    );
    expect(input.className).not.toContain('focus-visible:outline-none');
    expect(input.className).not.toContain('focus-visible:ring-');
    expect(inputRef.current).toBe(input);

    const label = screen.getByText('Mã cơ sở');
    expect(label.className).toContain('text-nt-ink');
    expect(label.className).toContain('leading-[1.45]');
  });

  it('renders Select with ref forwarding, invalid state, and solid focus-visible outline', () => {
    const selectRef = createRef<HTMLSelectElement>();

    render(
      <div>
        <Label htmlFor="service-select">Dịch vụ</Label>
        <Select id="service-select" ref={selectRef} aria-invalid="true" defaultValue="svc-1">
          <option value="svc-1">Khám tổng quát</option>
          <option value="svc-2">Xét nghiệm</option>
        </Select>
      </div>
    );

    const select = screen.getByLabelText('Dịch vụ');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select.className).toContain('min-h-[48px]');
    expect(select.className).toContain('rounded-nt-control');
    expect(select.className).toContain('border-nt-rule-strong');
    expect(select.className).toContain('bg-nt-surface');
    expect(select.className).toContain('focus-visible:outline-2');
    expect(select.className).toContain('focus-visible:outline-offset-2');
    expect(select.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(select.className).toContain(
      'aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger'
    );
    expect(select.className).not.toContain('focus-visible:outline-none');
    expect(select.className).not.toContain('focus:outline-none');
    expect(selectRef.current).toBe(select);
  });

  it('renders Textarea with ref forwarding, invalid state, and solid focus-visible outline', () => {
    const textareaRef = createRef<HTMLTextAreaElement>();

    render(
      <div>
        <Label htmlFor="cancel-note">Lý do hủy</Label>
        <Textarea id="cancel-note" ref={textareaRef} aria-invalid="true" placeholder="Nhập lý do" />
      </div>
    );

    const textarea = screen.getByLabelText('Lý do hủy');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.className).toContain('min-h-[96px]');
    expect(textarea.className).toContain('rounded-nt-control');
    expect(textarea.className).toContain('border-nt-rule-strong');
    expect(textarea.className).toContain('bg-nt-surface');
    expect(textarea.className).toContain('placeholder:text-nt-ink-subtle');
    expect(textarea.className).toContain('focus-visible:outline-2');
    expect(textarea.className).toContain('focus-visible:outline-offset-2');
    expect(textarea.className).toContain('focus-visible:outline-nt-focus-ring');
    expect(textarea.className).toContain(
      'aria-[invalid=true]:focus-visible:outline-nt-focus-ring-danger'
    );
    expect(textarea.className).not.toContain('focus-visible:outline-none');
    expect(textarea.className).not.toContain('focus:outline-none');
    expect(textareaRef.current).toBe(textarea);
  });

  it('renders Card structure and Alert with role="alert" for warning/destructive variants', () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>Đăng nhập nhân sự</CardTitle>
          <CardDescription>Mô tả</CardDescription>
        </CardHeader>
        <CardContent>
          <Alert variant="warning">
            <AlertTitle>Cảnh báo</AlertTitle>
            <AlertDescription>Đang chờ phê duyệt</AlertDescription>
          </Alert>
        </CardContent>
        <CardFooter>Hỗ trợ</CardFooter>
      </Card>
    );

    expect(
      screen.getByRole('heading', { level: 2, name: 'Đăng nhập nhân sự' })
    ).toBeInTheDocument();
    expect(screen.getByText('Mô tả')).toBeInTheDocument();
    expect(screen.getByText('Hỗ trợ')).toBeInTheDocument();

    const card = container.firstElementChild;
    expect(card?.className).toContain('rounded-nt-pane');
    expect(card?.className).toContain('border-nt-rule');
    expect(card?.className).toContain('bg-nt-surface');

    const alert = screen.getByRole('alert');
    expect(screen.getByRole('heading', { level: 3, name: 'Cảnh báo' })).toBeInTheDocument();
    expect(alert).toHaveTextContent('Cảnh báo');
    expect(alert).toHaveTextContent('Đang chờ phê duyệt');
    expect(alert.className).toContain('border-nt-amber-border');
    expect(alert.className).toContain('bg-nt-amber-wash');
    expect(alert.className).toContain('text-nt-amber-ink');
  });

  it('supports configurable heading levels via the `as` prop on CardTitle and AlertTitle', () => {
    render(
      <div>
        <CardTitle as="h1">Tiêu đề trang</CardTitle>
        <CardTitle as="h3">Tiêu đề phụ</CardTitle>
        <CardTitle as="h4">Tiêu đề nhỏ</CardTitle>
        <AlertTitle as="h1">Thông báo chính</AlertTitle>
        <AlertTitle as="h2">Thông báo mục</AlertTitle>
        <AlertTitle as="h4">Thông báo chi tiết</AlertTitle>
      </div>
    );

    const h1Card = screen.getByRole('heading', { level: 1, name: 'Tiêu đề trang' });
    expect(h1Card.className).toContain('text-xl');
    expect(h1Card.className).toContain('font-bold');
    expect(screen.getByRole('heading', { level: 3, name: 'Tiêu đề phụ' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Tiêu đề nhỏ' })).toBeInTheDocument();

    const h1Alert = screen.getByRole('heading', { level: 1, name: 'Thông báo chính' });
    expect(h1Alert.className).toContain('font-semibold');
    expect(screen.getByRole('heading', { level: 2, name: 'Thông báo mục' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 4, name: 'Thông báo chi tiết' })
    ).toBeInTheDocument();
  });

  it('renders Tabs, RadioGroup/RadioCardGroup, and Calendar with opaque 2px offset focus-visible outlines', () => {
    render(
      <div>
        <Tabs defaultValue="tab-1">
          <TabsList aria-label="Danh mục">
            <TabsTrigger value="tab-1">Thẻ 1</TabsTrigger>
            <TabsTrigger value="tab-2">Thẻ 2</TabsTrigger>
          </TabsList>
          <TabsContent value="tab-1">Nội dung thẻ 1</TabsContent>
        </Tabs>

        <RadioGroup defaultValue="r1" aria-label="Tùy chọn cơ bản">
          <RadioGroupItem value="r1" aria-label="Lựa chọn 1" />
        </RadioGroup>

        <RadioCardGroup defaultValue="c1" aria-label="Dịch vụ">
          <RadioCardItem value="c1" tone="tenant">
            Khám tổng quát
          </RadioCardItem>
          <RadioCardItem value="c2" tone="brand">
            Xét nghiệm
          </RadioCardItem>
        </RadioCardGroup>

        <Calendar
          mode="single"
          month={new Date(2026, 11, 1)}
          selected={new Date(2026, 11, 15)}
          aria-label="Chọn ngày khám"
        />
      </div>
    );

    const tabTrigger = screen.getByRole('tab', { name: 'Thẻ 1' });
    const tabPanel = screen.getByRole('tabpanel');
    const radioItem = screen.getByRole('radio', { name: 'Lựa chọn 1' });
    const tenantRadioCard = screen.getByRole('radio', { name: 'Khám tổng quát' });
    const brandRadioCard = screen.getByRole('radio', { name: 'Xét nghiệm' });
    const prevMonthBtn = screen.getByRole('button', { name: 'Tháng trước' });
    const nextMonthBtn = screen.getByRole('button', { name: 'Tháng sau' });
    const dayButton = screen.getByRole('button', { name: /15/ });

    for (const control of [
      tabTrigger,
      tabPanel,
      radioItem,
      tenantRadioCard,
      brandRadioCard,
      prevMonthBtn,
      nextMonthBtn,
      dayButton,
    ]) {
      expect(control.className).toContain('focus-visible:outline-2');
      expect(control.className).toContain('focus-visible:outline-offset-2');
      expect(control.className).toContain('focus-visible:outline-nt-focus-ring');
      expect(control.className).not.toContain('focus-visible:outline-none');
      expect(control.className).not.toContain('focus-visible:ring-');
    }

    expect(tenantRadioCard.className).toContain(
      'data-[state=checked]:border-nt-tenant-brand-border'
    );
    expect(tenantRadioCard.className).toContain('data-[state=checked]:bg-nt-tenant-brand-wash');
    expect(tenantRadioCard.className).not.toContain('data-[state=checked]:bg-nt-brand-wash');
    expect(brandRadioCard.className).toContain('data-[state=checked]:border-nt-brand-border');
    expect(dayButton.className).toContain('border-nt-tenant-brand-border');
    expect(dayButton.className).toContain('bg-nt-tenant-brand-wash');
    expect(dayButton.className).not.toContain('bg-nt-brand-wash');
  });

  it('styles info Alert with contrast-safe brand border and ink tokens', () => {
    render(
      <Alert variant="info">
        <AlertTitle>Thông tin</AlertTitle>
        <AlertDescription>Chi tiết thông tin</AlertDescription>
      </Alert>
    );

    const alert = screen.getByRole('alert');
    expect(alert.className).toContain('border-nt-brand-border');
    expect(alert.className).toContain('bg-nt-brand-wash');
    expect(alert.className).toContain('text-nt-brand-ink');
    expect(alert.className).toContain('[&>svg]:text-nt-brand-ink');
    expect(alert.className).not.toContain('text-nt-brand-strong');
  });

  it('defines derived tenant tokens and scoped [data-tenant-theme="customer"] inheritance in globals.css', () => {
    const css = readProjectSource('src/app/globals.css');

    expect(css).toContain('--nt-brand-ink:');
    expect(css).toContain('--nt-tenant-brand-strong:');
    expect(css).toContain('--nt-tenant-brand-wash:');
    expect(css).toContain('--nt-tenant-brand-border:');
    expect(css).toContain('--nt-tenant-brand-ink:');
    expect(css).toContain('--nt-tenant-focus-ring:');
    expect(css).toContain('--nt-brand-foreground:');
    expect(css).toContain('color-mix(in srgb, var(--nt-tenant-brand)');
    expect(css).not.toContain(
      '--nt-tenant-brand-border: color-mix(in srgb, var(--nt-tenant-brand)'
    );
    expect(css).toContain('--color-nt-brand-ink: var(--nt-brand-ink);');
    expect(css).toContain('--color-nt-tenant-brand-strong: var(--nt-tenant-brand-strong);');
    expect(css).toContain('--color-nt-tenant-brand-wash: var(--nt-tenant-brand-wash);');
    expect(css).toContain('--color-nt-tenant-brand-border: var(--nt-tenant-brand-border);');
    expect(css).toContain('--color-nt-tenant-brand-ink: var(--nt-tenant-brand-ink);');
    expect(css).toContain('--color-nt-tenant-focus-ring: var(--nt-tenant-focus-ring);');
    expect(css).toContain('--color-nt-brand-foreground: var(--nt-brand-foreground);');

    const scopedMatch = css.match(/\[data-tenant-theme='customer'\]\s*\{[^}]*--nt-brand:[^}]*\}/);
    expect(scopedMatch).not.toBeNull();
    const scopedRule = scopedMatch?.[0] ?? '';
    expect(scopedRule).toContain('--nt-brand: var(--nt-tenant-brand);');
    expect(scopedRule).toContain('--nt-brand-strong: var(--nt-tenant-brand-strong);');
    expect(scopedRule).toContain('--nt-brand-wash: var(--nt-tenant-brand-wash);');
    expect(scopedRule).toContain('--nt-brand-border: var(--nt-tenant-brand-border);');
    expect(scopedRule).toContain('--nt-brand-ink: var(--nt-tenant-brand-ink);');
    expect(scopedRule).toContain('--nt-brand-foreground: var(--nt-tenant-brand-contrast);');
    expect(scopedRule).toContain('--nt-focus-ring: var(--nt-tenant-focus-ring);');
    expect(scopedRule).not.toContain('--nt-on-brand:');
  });
});
