import type { NextResponse } from 'next/server';

import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
  type MappedBackendError,
} from '@/lib/bff/envelope';

import {
  rewriteFieldErrorsServicePointCopy,
  rewriteServicePointCopy,
  sanitizeCounterErrorText,
} from './counter-error-copy';

/**
 * Maps a failed Counter backend call into a plain Vietnamese recovery envelope
 * using the supplied domain message catalog, rewriting `chuyên viên` to
 * `Điểm phục vụ` and stripping raw error codes from UI-facing text.
 */
export function mapCounterDomainErrorEnvelope(
  input: MapBackendErrorInput,
  catalog: Record<string, string>
): MappedBackendError {
  const mapped = mapBackendErrorEnvelope(input);
  const envelope = backendErrorEnvelopeSchema.safeParse(input.payload);
  const rawCode = envelope.success ? envelope.data.errorCode : undefined;
  const rawMessage =
    envelope.success && typeof envelope.data.message === 'string'
      ? envelope.data.message
      : undefined;

  const domainMessage =
    rawCode && Object.prototype.hasOwnProperty.call(catalog, rawCode)
      ? catalog[rawCode]
      : undefined;

  const trimmedRaw = rawMessage?.trim() ?? '';
  const rewrittenRaw = trimmedRaw ? rewriteServicePointCopy(trimmedRaw) : '';
  const rawWasRewritten = rewrittenRaw.length > 0 && rewrittenRaw !== trimmedRaw;
  const candidate = domainMessage ?? (rawWasRewritten ? rewrittenRaw : mapped.message);
  const message = sanitizeCounterErrorText(candidate) || mapped.message;
  const data = rewriteFieldErrorsServicePointCopy(mapped.data);

  return {
    ...mapped,
    message,
    ...(data ? { data } : {}),
  };
}

export interface BuildCounterDomainErrorOptions {
  status?: number;
  extra?: Record<string, unknown>;
}

/**
 * Builds the BFF JSON error response for a Counter domain failure using the
 * supplied message catalog.
 */
export function buildCounterDomainErrorResponse(
  input: MapBackendErrorInput,
  catalog: Record<string, string>,
  options: BuildCounterDomainErrorOptions = {}
): NextResponse {
  const mapped = mapCounterDomainErrorEnvelope(input, catalog);
  const response = buildBffErrorResponse(
    options.status ?? mapped.status,
    mapped.errorCode,
    mapped.message,
    {
      ...(mapped.data ? { data: mapped.data } : {}),
      ...(options.extra ?? {}),
    }
  );

  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
