import { render, screen } from '@testing-library/react';
import Link from 'next/link';
import { createRef } from 'react';

import { Alert, AlertDescription, AlertTitle } from './alert';
import { Button } from './button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card';
import { Input } from './input';
import { Label } from './label';

describe('UI primitives', () => {
  it('renders accessible Button with >= 44px touch-target classes and supports asChild', () => {
    render(
      <>
        <Button size="lg">Tiếp tục</Button>
        <Button asChild variant="secondary">
          <Link href="/login">Quay lại</Link>
        </Button>
      </>
    );

    const primaryButton = screen.getByRole('button', { name: 'Tiếp tục' });
    expect(primaryButton.className).toContain('min-h-[48px]');
    expect(primaryButton.className).toContain('focus-visible:ring-4');
    expect(primaryButton.className).toContain('bg-nt-brand');
    expect(primaryButton.className).toContain('text-nt-on-brand');
    expect(primaryButton.className).toContain('rounded-nt-control');

    const linkButton = screen.getByRole('link', { name: 'Quay lại' });
    expect(linkButton).toHaveAttribute('href', '/login');
    expect(linkButton.className).toContain('min-h-[44px]');
    expect(linkButton.className).toContain('min-w-6');
    expect(linkButton.className).toContain('border-nt-rule-strong');
    expect(linkButton.className).toContain('bg-nt-surface');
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

  it('associates Label with Input and forwards ref + invalid state', () => {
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
    expect(inputRef.current).toBe(input);

    const label = screen.getByText('Mã cơ sở');
    expect(label.className).toContain('text-nt-ink');
    expect(label.className).toContain('leading-[1.45]');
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

    expect(screen.getByText('Đăng nhập nhân sự')).toBeInTheDocument();
    expect(screen.getByText('Mô tả')).toBeInTheDocument();
    expect(screen.getByText('Hỗ trợ')).toBeInTheDocument();

    const card = container.firstElementChild;
    expect(card?.className).toContain('rounded-nt-pane');
    expect(card?.className).toContain('border-nt-rule');
    expect(card?.className).toContain('bg-nt-surface');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Cảnh báo');
    expect(alert).toHaveTextContent('Đang chờ phê duyệt');
    expect(alert.className).toContain('border-nt-amber-border');
    expect(alert.className).toContain('bg-nt-amber-wash');
    expect(alert.className).toContain('text-nt-amber-ink');
  });
});
