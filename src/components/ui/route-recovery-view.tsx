import { TriangleExclamationPoint, FileQuestionMark, House, RotateCcw } from 'lucide-react';
import Link from 'next/link';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type RecoveryMode = 'operational' | 'customer' | 'platform' | 'widget';
export type RecoveryKind = 'error' | 'not-found';

export interface RecoveryLinkAction {
  href: string;
  label: string;
  useNativeAnchor?: boolean;
}

export interface RouteRecoveryViewProps {
  mode: RecoveryMode;
  kind?: RecoveryKind;
  contained?: boolean;
  eyebrow?: string;
  title: string;
  description: string;
  alertTitle?: string;
  alertMessage?: string;
  retryLabel?: string;
  retryDisabled?: boolean;
  onRetry?: () => void;
  primaryAction?: RecoveryLinkAction;
  secondaryAction?: RecoveryLinkAction;
  footerNote?: string;
}

function getContainerClassName(mode: RecoveryMode, contained: boolean): string {
  if (mode === 'widget') {
    return 'flex min-h-[260px] w-full flex-col items-center justify-center bg-nt-customer-canvas px-3 py-6 text-nt-ink';
  }

  const heightClass = contained ? 'min-h-[60vh]' : 'min-h-screen';

  switch (mode) {
    case 'platform':
      return cn(
        'flex flex-col items-center justify-center bg-nt-platform-canvas px-4 py-10 text-nt-ink sm:px-6',
        heightClass
      );
    case 'customer':
      return cn(
        'flex flex-col items-center justify-center bg-nt-customer-canvas px-4 py-10 text-nt-ink sm:px-6',
        heightClass
      );
    case 'operational':
    default:
      return cn(
        'flex flex-col items-center justify-center bg-nt-paper px-4 py-10 text-nt-ink sm:px-6',
        heightClass
      );
  }
}

function getCardClassName(mode: RecoveryMode): string {
  switch (mode) {
    case 'platform':
      return 'w-full max-w-[500px] border-nt-rule bg-nt-platform-surface text-nt-ink';
    case 'customer':
      return 'w-full max-w-[500px] border-nt-rule bg-nt-customer-card text-nt-ink';
    case 'widget':
      return 'w-full max-w-md border-nt-rule bg-nt-customer-card text-nt-ink';
    case 'operational':
    default:
      return 'w-full max-w-[500px]';
  }
}

function getEyebrowClassName(mode: RecoveryMode, kind: RecoveryKind): string {
  if (mode === 'platform') {
    return 'bg-nt-platform-accent-wash text-nt-platform-accent-strong';
  }
  if (kind === 'not-found') {
    return 'bg-nt-amber-wash text-nt-amber-ink';
  }
  return 'bg-nt-crimson-wash text-nt-crimson-ink';
}

function getPrimaryButtonVariant(mode: RecoveryMode): ButtonProps['variant'] {
  if (mode === 'platform') {
    return 'platform';
  }
  return 'default';
}

function getPrimaryButtonClassName(mode: RecoveryMode): string | undefined {
  if (mode === 'customer' || mode === 'widget') {
    return 'bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand hover:opacity-90';
  }
  return undefined;
}

function renderActionLink(
  action: RecoveryLinkAction,
  variant: ButtonProps['variant'],
  extraClassName?: string
) {
  const content = (
    <>
      <House className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{action.label}</span>
    </>
  );

  if (action.useNativeAnchor) {
    return (
      <Button asChild variant={variant} className={cn('w-full sm:w-auto', extraClassName)}>
        <a href={action.href}>{content}</a>
      </Button>
    );
  }

  return (
    <Button asChild variant={variant} className={cn('w-full sm:w-auto', extraClassName)}>
      <Link href={action.href}>{content}</Link>
    </Button>
  );
}

/**
 * Shared Vietnamese recovery surface for App Router error/404 boundaries and
 * client ErrorBoundary fallbacks across Operational, Customer, Platform
 * Governance, and embedded Widget modes.
 */
export function RouteRecoveryView({
  mode,
  kind = 'error',
  contained = false,
  eyebrow,
  title,
  description,
  alertTitle,
  alertMessage,
  retryLabel = 'Thử lại',
  retryDisabled = false,
  onRetry,
  primaryAction,
  secondaryAction,
  footerNote,
}: RouteRecoveryViewProps) {
  const isWidget = mode === 'widget';
  const isNotFound = kind === 'not-found';
  const resolvedEyebrow = eyebrow ?? (isNotFound ? 'Mã 404' : 'Sự cố hiển thị');
  const resolvedAlertTitle =
    alertTitle ?? (isNotFound ? 'Đường dẫn không tồn tại' : 'Không thể hoàn tất yêu cầu');
  const resolvedAlertMessage =
    alertMessage ??
    (isNotFound
      ? 'Trang bạn đang tìm có thể đã được di chuyển hoặc đường dẫn không chính xác.'
      : 'Đã xảy ra lỗi ngoài ý muốn trong quá trình tải giao diện. Bạn có thể thử lại ngay bây giờ.');

  const primaryVariant = getPrimaryButtonVariant(mode);
  const primaryClassName = getPrimaryButtonClassName(mode);
  const effectivePrimaryAction = isWidget ? undefined : primaryAction;
  const effectiveSecondaryAction = isWidget ? undefined : secondaryAction;

  const Wrapper = contained || isWidget ? 'section' : 'main';

  return (
    <Wrapper
      data-recovery-mode={mode}
      data-recovery-kind={kind}
      data-tenant-theme={mode === 'customer' || mode === 'widget' ? 'customer' : undefined}
      className={getContainerClassName(mode, contained)}
    >
      <Card className={getCardClassName(mode)}>
        <CardHeader className={cn('space-y-2', isWidget && 'p-5')}>
          <span
            className={cn(
              'inline-flex w-fit items-center rounded-nt-control px-2.5 py-1 text-xs font-semibold',
              getEyebrowClassName(mode, kind)
            )}
          >
            {resolvedEyebrow}
          </span>
          <CardTitle as={contained ? 'h2' : 'h1'} className={isWidget ? 'text-lg' : 'text-2xl'}>
            {title}
          </CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>

        <CardContent className={cn('space-y-5', isWidget && 'px-5 pb-5')}>
          <Alert variant={isNotFound ? 'warning' : 'destructive'}>
            {isNotFound ? (
              <FileQuestionMark className="h-4 w-4" aria-hidden="true" />
            ) : (
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            )}
            <AlertTitle as={contained ? 'h3' : 'h2'}>{resolvedAlertTitle}</AlertTitle>
            <AlertDescription>{resolvedAlertMessage}</AlertDescription>
          </Alert>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
            {onRetry ? (
              <Button
                type="button"
                variant={primaryVariant}
                className={cn('w-full sm:w-auto', primaryClassName)}
                disabled={retryDisabled}
                onClick={onRetry}
              >
                <RotateCcw
                  className={cn(
                    'h-4 w-4 shrink-0',
                    retryDisabled && 'animate-spin motion-reduce:animate-none'
                  )}
                  aria-hidden="true"
                />
                <span>{retryLabel}</span>
              </Button>
            ) : null}

            {effectivePrimaryAction
              ? renderActionLink(
                  effectivePrimaryAction,
                  onRetry ? 'secondary' : primaryVariant,
                  onRetry ? undefined : primaryClassName
                )
              : null}

            {effectiveSecondaryAction
              ? renderActionLink(effectiveSecondaryAction, 'secondary')
              : null}
          </div>

          {!isWidget && footerNote ? (
            <p className="text-center text-xs text-nt-ink-muted">{footerNote}</p>
          ) : null}
        </CardContent>
      </Card>
    </Wrapper>
  );
}
