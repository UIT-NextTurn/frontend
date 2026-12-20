import type { MockRouteHandler } from './mock-backend-types';

export interface AuditFeedbackSummary {
  totalFeedbacks: number;
  averageRating: number;
  csatPercentage: number;
  negativeCount: number;
  ratingDistribution: Record<string, number>;
}

export interface AuditCalendarSettings {
  id: string;
  minLeadTimeHours: number;
  maxAdvanceBookingDays: number;
  cancellationDeadlineHours: number;
  specialistSelectionMode: 'NONE' | 'OPTIONAL';
  updatedAt: string;
}

export interface AuditIdpConfig {
  providerId: string;
  displayName: string;
  clientId: string;
  emailDomains: string[];
  enabled: boolean;
}

export interface AuditMockFailure {
  status: number;
  errorCode: string;
  message: string;
}

export interface AuditMockState {
  feedbackForms: Map<string, Record<string, unknown>>;
  feedbackFailures: Map<string, AuditMockFailure>;
  feedbackSubmittedTokens: Set<string>;
  feedbackSummary: AuditFeedbackSummary;
  feedbackRows: Array<Record<string, unknown>>;
  idpConfig: AuditIdpConfig | null;
  calendarSettings: AuditCalendarSettings;
}

function createDefaultFeedbackSummary(): AuditFeedbackSummary {
  return {
    totalFeedbacks: 2,
    averageRating: 4.5,
    csatPercentage: 100,
    negativeCount: 1,
    ratingDistribution: { '1': 0, '2': 1, '3': 0, '4': 0, '5': 1 },
  };
}

function createDefaultCalendarSettings(): AuditCalendarSettings {
  return {
    id: 'cal-settings-1',
    minLeadTimeHours: 2,
    maxAdvanceBookingDays: 14,
    cancellationDeadlineHours: 12,
    specialistSelectionMode: 'OPTIONAL',
    updatedAt: '2026-12-20T08:00:00Z',
  };
}

export function createAuditMockState(): AuditMockState {
  return {
    feedbackForms: new Map(),
    feedbackFailures: new Map(),
    feedbackSubmittedTokens: new Set(),
    feedbackSummary: createDefaultFeedbackSummary(),
    feedbackRows: [],
    idpConfig: null,
    calendarSettings: createDefaultCalendarSettings(),
  };
}

export function resetAuditMockState(state: AuditMockState): void {
  state.feedbackForms.clear();
  state.feedbackFailures.clear();
  state.feedbackSubmittedTokens.clear();
  state.feedbackSummary = createDefaultFeedbackSummary();
  state.feedbackRows = [];
  state.idpConfig = null;
  state.calendarSettings = createDefaultCalendarSettings();
}

/**
 * Supplemental mock routes for gaps not covered by the merged Wave 1 and Wave 2
 * mock modules: public Customer Feedback, tenant feedback monitor, calendar
 * settings, and Identity Provider settings.
 */
export function createMockAuditRoutes(auditState: AuditMockState): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, requestUrl, pathName, readJsonBody, writeJson } = ctx;

      const publicFeedbackMatch = /^\/api\/v1\/public\/feedback\/([^/]+)$/.exec(pathName);
      if (publicFeedbackMatch) {
        const token = decodeURIComponent(publicFeedbackMatch[1] ?? '');

        if (request.method === 'GET') {
          const failure = auditState.feedbackFailures.get(token);
          if (failure) {
            writeJson(response, failure.status, {
              success: false,
              errorCode: failure.errorCode,
              message: failure.message,
            });
            return true;
          }
          if (auditState.feedbackSubmittedTokens.has(token)) {
            writeJson(response, 409, {
              success: false,
              errorCode: 'FEEDBACK_003',
              message: 'Feedback already submitted',
            });
            return true;
          }
          const form = auditState.feedbackForms.get(token);
          if (!form) {
            writeJson(response, 404, {
              success: false,
              errorCode: 'FEEDBACK_001',
              message: 'Feedback link not found',
            });
            return true;
          }
          writeJson(response, 200, { success: true, data: form });
          return true;
        }

        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          const failure = auditState.feedbackFailures.get(token);
          if (failure) {
            writeJson(response, failure.status, {
              success: false,
              errorCode: failure.errorCode,
              message: failure.message,
            });
            return true;
          }
          const form = auditState.feedbackForms.get(token);
          if (!form) {
            writeJson(response, 404, {
              success: false,
              errorCode: 'FEEDBACK_001',
              message: 'Feedback link not found',
            });
            return true;
          }
          auditState.feedbackSubmittedTokens.add(token);
          writeJson(response, 200, {
            success: true,
            data: {
              ...form,
              ratingScore: typeof body.ratingScore === 'number' ? body.ratingScore : null,
            },
          });
          return true;
        }
      }

      if (request.method === 'GET' && pathName === '/api/v1/feedbacks/summary') {
        writeJson(response, 200, { success: true, data: auditState.feedbackSummary });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/feedbacks') {
        const page = Number(requestUrl.searchParams.get('page') ?? '0');
        const size = Number(requestUrl.searchParams.get('size') ?? '20');
        const start = page * size;
        const content = auditState.feedbackRows.slice(start, start + size);
        writeJson(response, 200, {
          success: true,
          data: {
            content,
            number: page,
            size,
            totalElements: auditState.feedbackRows.length,
            totalPages: Math.max(1, Math.ceil(auditState.feedbackRows.length / size)),
          },
        });
        return true;
      }

      if (pathName === '/api/v1/auth/idp') {
        if (request.method === 'GET') {
          if (!auditState.idpConfig) {
            writeJson(response, 404, {
              success: false,
              errorCode: 'ADMIN_008',
              message: 'Identity Provider not configured',
            });
            return true;
          }
          writeJson(response, 200, { success: true, data: auditState.idpConfig });
          return true;
        }

        if (request.method === 'POST') {
          const body = await readJsonBody(request);
          auditState.idpConfig = {
            providerId:
              typeof body.providerType === 'string' ? body.providerType.toLowerCase() : 'google',
            displayName:
              typeof body.displayName === 'string' ? body.displayName : 'Đăng nhập Google',
            clientId: typeof body.clientId === 'string' ? body.clientId : 'pk-alpha-client',
            emailDomains: [typeof body.emailDomain === 'string' ? body.emailDomain : 'pk-alpha.vn'],
            enabled: true,
          };
          writeJson(response, 200, { success: true, data: auditState.idpConfig });
          return true;
        }

        if (request.method === 'DELETE') {
          auditState.idpConfig = null;
          writeJson(response, 200, {
            success: true,
            data: { configured: false, config: null },
          });
          return true;
        }
      }

      if (pathName === '/api/v1/calendar/settings') {
        if (request.method === 'GET') {
          writeJson(response, 200, { success: true, data: auditState.calendarSettings });
          return true;
        }
        if (request.method === 'PUT') {
          const body = await readJsonBody(request);
          auditState.calendarSettings = {
            ...auditState.calendarSettings,
            minLeadTimeHours:
              typeof body.minLeadTimeHours === 'number'
                ? body.minLeadTimeHours
                : auditState.calendarSettings.minLeadTimeHours,
            maxAdvanceBookingDays:
              typeof body.maxAdvanceBookingDays === 'number'
                ? body.maxAdvanceBookingDays
                : auditState.calendarSettings.maxAdvanceBookingDays,
            cancellationDeadlineHours:
              typeof body.cancellationDeadlineHours === 'number'
                ? body.cancellationDeadlineHours
                : auditState.calendarSettings.cancellationDeadlineHours,
            specialistSelectionMode:
              body.specialistSelectionMode === 'NONE' || body.specialistSelectionMode === 'OPTIONAL'
                ? body.specialistSelectionMode
                : auditState.calendarSettings.specialistSelectionMode,
            updatedAt: new Date().toISOString(),
          };
          writeJson(response, 200, { success: true, data: auditState.calendarSettings });
          return true;
        }
      }

      void requestUrl;
      return false;
    },
  ];
}
