'use client';

import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { type FormEvent, useCallback, useMemo, useState } from 'react';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import { CommentField } from '@/features/feedback/comment-field';
import { CriteriaTags } from '@/features/feedback/criteria-tags';
import {
  feedbackErrorCopy,
  type FeedbackErrorState,
  resolveFeedbackErrorState,
} from '@/features/feedback/feedback-errors';
import {
  EMPTY_FEEDBACK_DRAFT,
  type FeedbackDraft,
  type FeedbackForm,
  feedbackFormSchema,
  toFeedbackSubmitRequest,
} from '@/features/feedback/feedback.schema';
import { FeedbackConfirmationCard } from '@/features/feedback/feedback-confirmation-card';
import { FeedbackStateCard } from '@/features/feedback/feedback-state-card';
import { FeedbackTicketSummary } from '@/features/feedback/feedback-ticket-summary';
import { StarRating } from '@/features/feedback/star-rating';

const feedbackSuccessEnvelopeSchema = z.object({
  success: z.literal(true),
  data: feedbackFormSchema,
});

const feedbackErrorEnvelopeSchema = z.object({
  success: z.literal(false),
  errorCode: z.string().optional(),
  message: z.string().optional(),
});

type FeedbackView =
  | { kind: 'loading' }
  | { kind: 'form'; form: FeedbackForm }
  | { kind: 'error'; state: FeedbackErrorState }
  | { kind: 'confirmed'; ratingScore: number };

type FeedbackTerminalView =
  { kind: 'error'; state: FeedbackErrorState } | { kind: 'confirmed'; ratingScore: number };

export const feedbackQueryKeys = {
  form: (tenantSlug: string, token: string) => ['feedback', 'form', tenantSlug, token] as const,
};

class FeedbackLoadError extends Error {
  readonly state: FeedbackErrorState;

  constructor(state: FeedbackErrorState) {
    super(state);
    this.name = 'FeedbackLoadError';
    this.state = state;
  }
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

async function fetchFeedbackForm(endpoint: string, signal: AbortSignal): Promise<FeedbackForm> {
  let response: Response;
  try {
    response = await fetch(endpoint, { headers: { Accept: 'application/json' }, signal });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    throw new FeedbackLoadError('unavailable');
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new FeedbackLoadError('unavailable');
  }

  const success = feedbackSuccessEnvelopeSchema.safeParse(payload);
  if (response.ok && success.success) {
    return success.data.data;
  }

  const failure = feedbackErrorEnvelopeSchema.safeParse(payload);
  throw new FeedbackLoadError(
    resolveFeedbackErrorState(failure.success ? failure.data.errorCode : undefined, response.status)
  );
}

export interface FeedbackExperienceProps {
  tenantSlug: string;
  token: string;
}

/**
 * Customer Feedback shell. It validates the one-time link through the
 * public tenant-scoped BFF route, renders Customer Feedback, and swaps to a
 * terminal confirmation card after a successful submission.
 */
export function FeedbackExperience({ tenantSlug, token }: FeedbackExperienceProps) {
  const [terminalView, setTerminalView] = useState<FeedbackTerminalView | null>(null);
  const [draft, setDraft] = useState<FeedbackDraft>(EMPTY_FEEDBACK_DRAFT);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const endpoint = `/api/public/${encodeURIComponent(tenantSlug)}/feedback/${encodeURIComponent(token)}`;

  const feedbackQuery = useQuery<FeedbackForm, FeedbackLoadError>({
    queryKey: feedbackQueryKeys.form(tenantSlug, token),
    queryFn: ({ signal }) => fetchFeedbackForm(endpoint, signal),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const view = useMemo<FeedbackView>(() => {
    if (terminalView) {
      return terminalView;
    }
    if (feedbackQuery.isPending || feedbackQuery.isRefetching) {
      return { kind: 'loading' };
    }
    if (feedbackQuery.data) {
      return { kind: 'form', form: feedbackQuery.data };
    }
    const state =
      feedbackQuery.error instanceof FeedbackLoadError ? feedbackQuery.error.state : 'unavailable';
    return { kind: 'error', state };
  }, [
    feedbackQuery.data,
    feedbackQuery.error,
    feedbackQuery.isPending,
    feedbackQuery.isRefetching,
    terminalView,
  ]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (view.kind !== 'form' || isSubmitting) {
        return;
      }

      if (draft.ratingScore === null) {
        setFormError('Vui lòng chọn số sao hài lòng trước khi gửi đánh giá.');
        return;
      }

      const requestPayload = toFeedbackSubmitRequest(draft);
      if (requestPayload === null) {
        return;
      }

      setFormError(null);
      setIsSubmitting(true);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        });
        const payload: unknown = await response.json();

        if (response.ok) {
          setTerminalView({ kind: 'confirmed', ratingScore: requestPayload.ratingScore });
          return;
        }

        const failure = feedbackErrorEnvelopeSchema.safeParse(payload);
        const state = resolveFeedbackErrorState(
          failure.success ? failure.data.errorCode : undefined,
          response.status
        );

        if (state === 'invalid-input' || state === 'unavailable') {
          setFormError(feedbackErrorCopy[state].description);
          return;
        }

        setTerminalView({ kind: 'error', state });
      } catch {
        setFormError(feedbackErrorCopy.unavailable.description);
      } finally {
        setIsSubmitting(false);
      }
    },
    [draft, endpoint, isSubmitting, view.kind]
  );

  function toggleTag(tag: string) {
    setDraft((current) => ({
      ...current,
      criteriaTags: current.criteriaTags.includes(tag)
        ? current.criteriaTags.filter((item) => item !== tag)
        : [...current.criteriaTags, tag],
    }));
  }

  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-8 text-nt-ink">
      <div className="mx-auto w-full max-w-md space-y-4">
        {view.kind === 'loading' ? (
          <FormPaneSkeleton
            fields={3}
            showActions
            surface="customer"
            label="Đang tải liên kết đánh giá..."
            className="rounded-nt-ticket"
          />
        ) : null}

        {view.kind === 'error' ? (
          <FeedbackStateCard
            state={view.state}
            tenantSlug={tenantSlug}
            onRetry={() => {
              setTerminalView(null);
              void feedbackQuery.refetch();
            }}
          />
        ) : null}

        {view.kind === 'confirmed' ? (
          <FeedbackConfirmationCard ratingScore={view.ratingScore} tenantSlug={tenantSlug} />
        ) : null}

        {view.kind === 'form' ? (
          <Card className="rounded-nt-ticket">
            <CardHeader className="space-y-1">
              <CardTitle as="h1" className="text-lg">
                Đánh giá trải nghiệm
              </CardTitle>
              <p className="text-sm text-nt-ink-muted">
                Chia sẻ cảm nhận của bạn về lượt phục vụ vừa qua.
              </p>
            </CardHeader>
            <CardContent className="space-y-5">
              <FeedbackTicketSummary form={view.form} />

              <form noValidate onSubmit={handleSubmit} className="space-y-5">
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-nt-ink">Mức độ hài lòng</legend>
                  <StarRating
                    value={draft.ratingScore}
                    disabled={isSubmitting}
                    onChange={(score) => {
                      setFormError(null);
                      setDraft((current) => ({ ...current, ratingScore: score }));
                    }}
                  />
                </fieldset>

                <CriteriaTags
                  tags={view.form.availableCriteriaTags}
                  selected={draft.criteriaTags}
                  disabled={isSubmitting}
                  onToggle={toggleTag}
                />

                <CommentField
                  value={draft.comment}
                  disabled={isSubmitting}
                  onChange={(comment) => setDraft((current) => ({ ...current, comment }))}
                />

                {formError ? (
                  <p role="alert" className="text-sm font-medium text-nt-crimson-ink">
                    {formError}
                  </p>
                ) : null}

                <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      Đang gửi đánh giá...
                    </>
                  ) : (
                    'Gửi đánh giá'
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </CustomerMainSurface>
  );
}
