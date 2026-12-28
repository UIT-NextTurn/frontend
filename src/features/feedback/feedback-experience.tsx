'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import { CommentField } from '@/features/feedback/comment-field';
import { CriteriaTags } from '@/features/feedback/criteria-tags';
import { FeedbackConfirmationCard } from '@/features/feedback/feedback-confirmation-card';
import {
  feedbackErrorCopy,
  type FeedbackErrorState,
  resolveFeedbackErrorState,
} from '@/features/feedback/feedback-errors';
import {
  EMPTY_FEEDBACK_DRAFT,
  type FeedbackDraftFormInput,
  type FeedbackDraftFormOutput,
  feedbackDraftFormSchema,
  type FeedbackForm,
  parseFeedbackErrorCode,
  parseFeedbackSuccessEnvelope,
  toFeedbackSubmitRequest,
} from '@/features/feedback/feedback.schema';
import { FeedbackStateCard } from '@/features/feedback/feedback-state-card';
import { FeedbackTicketSummary } from '@/features/feedback/feedback-ticket-summary';
import { StarRating } from '@/features/feedback/star-rating';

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

  const form = response.ok ? parseFeedbackSuccessEnvelope(payload) : null;
  if (form) {
    return form;
  }

  throw new FeedbackLoadError(
    resolveFeedbackErrorState(parseFeedbackErrorCode(payload), response.status)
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
  const ratingErrorId = useId();
  const [terminalView, setTerminalView] = useState<FeedbackTerminalView | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);

  const {
    control,
    handleSubmit,
    clearErrors,
    formState: { errors },
  } = useForm<FeedbackDraftFormInput, unknown, FeedbackDraftFormOutput>({
    resolver: zodResolver(feedbackDraftFormSchema),
    defaultValues: EMPTY_FEEDBACK_DRAFT,
  });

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

  const onValidSubmit = async (values: FeedbackDraftFormOutput) => {
    if (view.kind !== 'form') {
      return;
    }

    const requestPayload = toFeedbackSubmitRequest(values);
    if (requestPayload === null) {
      return;
    }

    setFormError(null);
    setIsSending(true);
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

      const state = resolveFeedbackErrorState(parseFeedbackErrorCode(payload), response.status);

      if (state === 'invalid-input' || state === 'unavailable') {
        setFormError(feedbackErrorCopy[state].description);
        return;
      }

      setTerminalView({ kind: 'error', state });
    } catch {
      setFormError(feedbackErrorCopy.unavailable.description);
    } finally {
      setIsSending(false);
    }
  };

  const ratingError = errors.ratingScore?.message;
  const displayedFormError = ratingError ?? formError;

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

              <form noValidate onSubmit={handleSubmit(onValidSubmit)} className="space-y-5">
                <Controller
                  control={control}
                  name="ratingScore"
                  render={({ field }) => (
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium text-nt-ink">Mức độ hài lòng</legend>
                      <StarRating
                        ref={field.ref}
                        aria-required="true"
                        aria-invalid={ratingError ? true : undefined}
                        aria-describedby={ratingError ? ratingErrorId : undefined}
                        value={field.value}
                        disabled={isSending}
                        onChange={(score) => {
                          clearErrors('ratingScore');
                          setFormError(null);
                          field.onChange(score);
                        }}
                      />
                    </fieldset>
                  )}
                />

                <Controller
                  control={control}
                  name="criteriaTags"
                  render={({ field }) => (
                    <CriteriaTags
                      tags={view.form.availableCriteriaTags}
                      selected={field.value}
                      disabled={isSending}
                      onToggle={(tag) => {
                        const nextTags = field.value.includes(tag)
                          ? field.value.filter((item) => item !== tag)
                          : [...field.value, tag];
                        field.onChange(nextTags);
                      }}
                    />
                  )}
                />

                <Controller
                  control={control}
                  name="comment"
                  render={({ field }) => (
                    <CommentField
                      value={field.value}
                      disabled={isSending}
                      onChange={field.onChange}
                    />
                  )}
                />

                {displayedFormError ? (
                  <p
                    id={ratingErrorId}
                    role="alert"
                    className="text-sm font-medium text-nt-crimson-ink"
                  >
                    {displayedFormError}
                  </p>
                ) : null}

                <Button type="submit" size="lg" className="w-full" disabled={isSending}>
                  {isSending ? (
                    <>
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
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
