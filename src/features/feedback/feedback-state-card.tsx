'use client';

import { AlertTriangle, Ban, Clock, Link2Off, RefreshCw, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { feedbackErrorCopy, type FeedbackErrorState } from '@/features/feedback/feedback-errors';

function stateIcon(state: FeedbackErrorState): ReactNode {
  switch (state) {
    case 'expired':
      return <Clock className="h-6 w-6" aria-hidden="true" />;
    case 'already-submitted':
      return <Ban className="h-6 w-6" aria-hidden="true" />;
    case 'incomplete-service':
      return <AlertTriangle className="h-6 w-6" aria-hidden="true" />;
    case 'invalid-link':
      return <Link2Off className="h-6 w-6" aria-hidden="true" />;
    case 'invalid-input':
      return <AlertTriangle className="h-6 w-6" aria-hidden="true" />;
    case 'unavailable':
      return <WifiOff className="h-6 w-6" aria-hidden="true" />;
  }
}

function stateTone(state: FeedbackErrorState): string {
  switch (state) {
    case 'expired':
    case 'incomplete-service':
      return 'border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink';
    case 'already-submitted':
      return 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink';
    default:
      return 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink';
  }
}

export interface FeedbackStateCardProps {
  state: FeedbackErrorState;
  onRetry?: () => void;
}

/**
 * Full-card Vietnamese state for an unusable feedback link. Raw backend error
 * codes never reach this surface.
 */
export function FeedbackStateCard({ state, onRetry }: FeedbackStateCardProps) {
  const copy = feedbackErrorCopy[state];

  return (
    <Card role="alert" className="rounded-nt-ticket">
      <CardHeader className="space-y-3">
        <div
          className={`flex h-12 w-12 items-center justify-center rounded-full border ${stateTone(state)}`}
        >
          {stateIcon(state)}
        </div>
        <CardTitle className="text-lg">{copy.title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm leading-relaxed text-nt-ink-muted">{copy.description}</p>
        {copy.retryable && onRetry ? (
          <Button type="button" variant="secondary" size="lg" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Thử lại
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
