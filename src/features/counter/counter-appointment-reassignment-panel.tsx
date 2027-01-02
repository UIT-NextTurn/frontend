'use client';

import { ArrowRightLeft, AlertTriangle } from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

import { REASSIGNMENT_COPY } from './counter-intake-copy';
import type { AppointedServicePointAvailability } from './counter-intake-view';
import type { ServicePointDockItem } from './counter-service-point-dispatch';
import type { CounterAppointment } from './counter-snapshot.schema';
import type { ReassignAppointmentProviderRequest } from './counter-transition.schema';

const AUTO_ROUTE_SENTINEL = '__auto__';

export interface CounterAppointmentReassignmentPanelProps {
  appointment: CounterAppointment;
  availability: AppointedServicePointAvailability;
  eligibleServicePoints: ServicePointDockItem[];
  isSubmitting: boolean;
  errorMessage: string | null;
  idPrefix: string;
  onConfirm: (input: ReassignAppointmentProviderRequest) => void | Promise<void>;
  onCancel: () => void;
}

/**
 * Inline Consensual Service Point Reassignment panel shared by the Counter
 * Intake form and Appointment lookup rows. Preserves selection, consent, and
 * reason state when the parent reports a concurrent conflict and refreshes the
 * live snapshot.
 */
export function CounterAppointmentReassignmentPanel({
  appointment,
  availability,
  eligibleServicePoints,
  isSubmitting,
  errorMessage,
  idPrefix,
  onConfirm,
  onCancel,
}: CounterAppointmentReassignmentPanelProps) {
  const [selectedTarget, setSelectedTarget] = useState('');
  const [customerConsented, setCustomerConsented] = useState(false);
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const targetSelectId = `${idPrefix}-target-${appointment.id}`;
  const targetErrorId = `${idPrefix}-target-error-${appointment.id}`;
  const consentCheckboxId = `${idPrefix}-consent-${appointment.id}`;
  const reasonTextareaId = `${idPrefix}-reason-${appointment.id}`;

  const isTargetValid =
    !selectedTarget ||
    selectedTarget === AUTO_ROUTE_SENTINEL ||
    eligibleServicePoints.some((item) => item.providerId === selectedTarget);
  const isStaleTarget = Boolean(selectedTarget) && !isTargetValid;

  const handleSubmit = async () => {
    const target = selectedTarget.trim();
    if (!target) {
      setValidationError(REASSIGNMENT_COPY.selectionRequiredError);
      return;
    }
    if (isStaleTarget) {
      setValidationError(
        'Điểm phục vụ đã chọn hiện không còn khả dụng. Vui lòng chọn Điểm phục vụ khác hoặc Tự động cân bằng.'
      );
      return;
    }
    if (!customerConsented) {
      setValidationError(REASSIGNMENT_COPY.consentRequiredError);
      return;
    }

    setValidationError(null);
    const trimmedReason = reason.trim();
    const payload: ReassignAppointmentProviderRequest =
      target === AUTO_ROUTE_SENTINEL
        ? {
            autoRoute: true,
            ...(trimmedReason ? { reason: trimmedReason } : {}),
          }
        : {
            providerId: target,
            ...(trimmedReason ? { reason: trimmedReason } : {}),
          };

    await onConfirm(payload);
  };

  return (
    <div
      data-row-action="reassign"
      data-testid={`${idPrefix}-panel-${appointment.id}`}
      className="space-y-3 rounded-nt-control border border-nt-rule bg-nt-surface p-3"
    >
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-nt-ink">
          <ArrowRightLeft className="h-3.5 w-3.5 text-nt-brand" aria-hidden="true" />
          <span>{REASSIGNMENT_COPY.heading}</span>
        </p>
        <p className="text-xs text-nt-ink-muted">
          Trạng thái hiện tại:{' '}
          <span className="font-semibold text-nt-ink">{availability.label}</span>
          {availability.providerName ? ` (${availability.providerName})` : ''}.
        </p>
        {availability.detail ? (
          <p className="flex items-center gap-1 text-xs text-nt-amber-ink">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{availability.detail}</span>
          </p>
        ) : null}
      </div>

      <div className="space-y-1">
        <label htmlFor={targetSelectId} className="block text-xs font-semibold text-nt-ink">
          {REASSIGNMENT_COPY.targetLabel}
        </label>
        <Select
          id={targetSelectId}
          aria-label={REASSIGNMENT_COPY.targetLabel}
          aria-invalid={isStaleTarget ? 'true' : undefined}
          aria-describedby={isStaleTarget ? targetErrorId : undefined}
          value={selectedTarget}
          onChange={(event) => {
            setSelectedTarget(event.target.value);
            if (validationError) {
              setValidationError(null);
            }
          }}
          disabled={isSubmitting}
          className="min-h-10 px-3 py-2"
        >
          <option value="">{REASSIGNMENT_COPY.targetPlaceholder}</option>
          <option value={AUTO_ROUTE_SENTINEL}>{REASSIGNMENT_COPY.autoRouteOption}</option>
          {isStaleTarget ? (
            <option value={selectedTarget} disabled>
              Lựa chọn trước đó (không còn khả dụng)
            </option>
          ) : null}
          {eligibleServicePoints.map((item) =>
            item.providerId ? (
              <option key={item.providerId} value={item.providerId}>
                {item.fullName} ({item.availabilityLabel})
              </option>
            ) : null
          )}
        </Select>
        {isStaleTarget ? (
          <p
            id={targetErrorId}
            role="alert"
            data-testid={`${idPrefix}-target-stale-${appointment.id}`}
            className="text-xs font-medium text-nt-crimson-ink"
          >
            Điểm phục vụ đã chọn hiện không còn khả dụng. Vui lòng chọn Điểm phục vụ khác hoặc Tự
            động cân bằng.
          </p>
        ) : null}
        {eligibleServicePoints.length === 0 ? (
          <p className="text-xs text-nt-ink-muted">{REASSIGNMENT_COPY.noAlternativesHint}</p>
        ) : null}
      </div>

      <label
        htmlFor={consentCheckboxId}
        className="flex cursor-pointer items-start gap-2 rounded-nt-control border border-nt-rule bg-nt-paper p-2.5 text-xs text-nt-ink"
      >
        <input
          id={consentCheckboxId}
          type="checkbox"
          checked={customerConsented}
          disabled={isSubmitting}
          onChange={(event) => {
            setCustomerConsented(event.target.checked);
            if (validationError) {
              setValidationError(null);
            }
          }}
          className="mt-0.5 h-4 w-4 accent-nt-brand"
        />
        <span className="font-medium">{REASSIGNMENT_COPY.consentLabel}</span>
      </label>

      <div className="space-y-1">
        <label htmlFor={reasonTextareaId} className="block text-xs font-semibold text-nt-ink">
          {REASSIGNMENT_COPY.reasonLabel}
        </label>
        <Textarea
          id={reasonTextareaId}
          maxLength={500}
          value={reason}
          disabled={isSubmitting}
          onChange={(event) => setReason(event.target.value)}
          placeholder={REASSIGNMENT_COPY.reasonPlaceholder}
          className="min-h-16 px-3 py-2"
        />
      </div>

      {validationError ? (
        <p
          role="alert"
          data-testid={`${idPrefix}-validation-${appointment.id}`}
          className={cn(
            'rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-2.5 text-xs text-nt-crimson-ink'
          )}
        >
          {validationError}
        </p>
      ) : null}

      {errorMessage ? (
        <Alert variant="destructive" data-testid={`${idPrefix}-error-${appointment.id}`}>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isSubmitting || isStaleTarget}
          onClick={() => void handleSubmit()}
          className="gap-1.5 text-xs"
        >
          <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {isSubmitting ? REASSIGNMENT_COPY.submittingLabel : REASSIGNMENT_COPY.confirmLabel}
          </span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isSubmitting}
          onClick={onCancel}
          className="bg-nt-surface text-xs"
        >
          {REASSIGNMENT_COPY.cancelLabel}
        </Button>
      </div>
    </div>
  );
}
