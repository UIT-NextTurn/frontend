import {
  BACKEND_CAPABILITY_NOT_RUN_REASON,
  LIVE_CUSTOMER_PHONE_MISSING_REASON,
  LIVE_E2E_OPT_IN_REASON,
  LIVE_EMAIL_MISSING_REASON,
  LIVE_OTP_CODE_MISSING_REASON,
  LIVE_PREFLIGHT_NOT_RUN_REASON,
  LIVE_TICKET_CODE_MISSING_REASON,
  buildMissingServicePointContractReason,
  evaluateBackend5a9c615Probe,
  evaluateCustomerBookingGateReasons,
  evaluateCustomerOtpIssueGateReasons,
  evaluateCustomerVerifyGate,
  evaluatePublicTicketGateReasons,
  findMockKeycloakTokenPrefix,
  getLiveE2eOptInGate,
  isLiveE2eEnabled,
  readBackendErrorCode,
  type LiveGateCheck,
} from '../../live-e2e/support/live-gates';
import { parseProbeOutput, type LivePreflightResult } from '../../live-e2e/support/live-preflight';

const OPT_IN_ENV = { NEXTTURN_LIVE_E2E: '1' };

const READY_GATE: LiveGateCheck = { ready: true, reason: null };

function successfulPreflight(): LivePreflightResult {
  const output = [
    'OK   backend health -> HTTP 200 (219 bytes)',
    'OK   backend openapi -> HTTP 200 (202450 bytes)',
    'OK   keycloak realm nextturn -> HTTP 200 (636 bytes)',
    'summary: 3/3 endpoints reachable',
  ].join('\n');
  return {
    ok: true,
    probeScriptPath: 'probe.py',
    report: parseProbeOutput(output),
    blockers: [],
    output,
    errorMessage: null,
  };
}

function failedPreflight(): LivePreflightResult {
  return {
    ok: false,
    probeScriptPath: 'probe.py',
    report: parseProbeOutput('FAIL backend health\n  error: refused\n'),
    blockers: [
      'Backend nextturn-dev.li-pomano.ts.net:8080 is unreachable (backend health failed: refused).',
    ],
    output: 'FAIL backend health\n  error: refused\n',
    errorMessage: 'Command failed',
  };
}

describe('live opt-in gate', () => {
  it('requires NEXTTURN_LIVE_E2E=1', () => {
    expect(isLiveE2eEnabled({ NEXTTURN_LIVE_E2E: '1' })).toBe(true);
    expect(isLiveE2eEnabled({ NEXTTURN_LIVE_E2E: 'true' })).toBe(false);
    expect(isLiveE2eEnabled({})).toBe(false);
  });

  it('returns the explicit opt-in reason when disabled', () => {
    expect(getLiveE2eOptInGate({})).toEqual({
      ready: false,
      reason: LIVE_E2E_OPT_IN_REASON,
    });
    expect(getLiveE2eOptInGate(OPT_IN_ENV)).toEqual(READY_GATE);
  });
});

describe('backend error envelope helpers', () => {
  it('reads errorCode from envelopes only when it is a string', () => {
    expect(readBackendErrorCode({ errorCode: 'SYS_009' })).toBe('SYS_009');
    expect(readBackendErrorCode({ errorCode: 42 })).toBeNull();
    expect(readBackendErrorCode(null)).toBeNull();
    expect(readBackendErrorCode('not-an-object')).toBeNull();
    expect(readBackendErrorCode([])).toBeNull();
  });
});

describe('findMockKeycloakTokenPrefix', () => {
  it('detects mock access and refresh tokens without exposing the token body', () => {
    expect(
      findMockKeycloakTokenPrefix({
        data: { accessToken: 'mock-keycloak-customer-access-token-a@b.vn' },
      })
    ).toBe('accessToken=mock-keycloak-*');
    expect(
      findMockKeycloakTokenPrefix({
        data: { refreshToken: 'mock-keycloak-customer-refresh-token-a@b.vn' },
      })
    ).toBe('refreshToken=mock-keycloak-*');
    expect(findMockKeycloakTokenPrefix({ data: { idToken: 'mock-keycloak-id-token' } })).toBe(
      'idToken=mock-keycloak-*'
    );
  });

  it('returns null for real tokens and malformed payloads', () => {
    expect(
      findMockKeycloakTokenPrefix({ data: { accessToken: 'eyJhbGciOiJSUzI1NiJ9.payload.sig' } })
    ).toBeNull();
    expect(findMockKeycloakTokenPrefix({ data: { accessToken: 123 } })).toBeNull();
    expect(findMockKeycloakTokenPrefix({ data: [] })).toBeNull();
    expect(findMockKeycloakTokenPrefix({ data: 'x' })).toBeNull();
    expect(findMockKeycloakTokenPrefix(null)).toBeNull();
  });
});

describe('evaluateBackend5a9c615Probe', () => {
  it('accepts 401 SYS_008 from an allowlisted origin as the 5a9c615 capability', () => {
    expect(evaluateBackend5a9c615Probe({ status: 401, errorCode: 'SYS_008' })).toEqual(READY_GATE);
  });

  it('skips when the old cross-site origin rejection returns 403 SYS_009', () => {
    const gate = evaluateBackend5a9c615Probe({ status: 403, errorCode: 'SYS_009' });
    expect(gate.ready).toBe(false);
    expect(gate.reason).toContain('not deployed at 5a9c615');
    expect(gate.reason).toContain('403 SYS_009');
  });

  it('skips with diagnostics on transport errors and unexpected statuses', () => {
    const transport = evaluateBackend5a9c615Probe({
      status: null,
      transportError: 'ECONNREFUSED',
    });
    expect(transport.ready).toBe(false);
    expect(transport.reason).toContain('ECONNREFUSED');
    expect(transport.reason).toContain('5a9c615');

    const noResponse = evaluateBackend5a9c615Probe({ status: null });
    expect(noResponse.reason).toContain('no HTTP response');

    const unexpected = evaluateBackend5a9c615Probe({ status: 502, errorCode: 'SYS_001' });
    expect(unexpected.ready).toBe(false);
    expect(unexpected.reason).toContain('HTTP 502 SYS_001');

    const unexpectedNoCode = evaluateBackend5a9c615Probe({ status: 500 });
    expect(unexpectedNoCode.reason).toContain('HTTP 500.');
  });
});

describe('evaluateCustomerVerifyGate', () => {
  it('accepts a real token with a granted userId', () => {
    expect(
      evaluateCustomerVerifyGate({
        status: 200,
        payload: { success: true, data: { accessToken: 'eyJ.token.sig', userId: 'user-1' } },
      })
    ).toEqual(READY_GATE);
  });

  it('skips explicitly for mock-keycloak tokens', () => {
    const gate = evaluateCustomerVerifyGate({
      status: 200,
      payload: {
        success: true,
        data: { accessToken: 'mock-keycloak-customer-access-token-a@b.vn', userId: 'user-1' },
      },
    });
    expect(gate.ready).toBe(false);
    expect(gate.reason).toContain('Keycloak service-account fix has not landed');
    expect(gate.reason).toContain('mock-keycloak-*');
  });

  it('skips when the token response omits accessToken or userId', () => {
    const noToken = evaluateCustomerVerifyGate({
      status: 200,
      payload: { success: true, data: { userId: 'user-1' } },
    });
    expect(noToken.ready).toBe(false);
    expect(noToken.reason).toContain('no accessToken');

    const noUserId = evaluateCustomerVerifyGate({
      status: 200,
      payload: { success: true, data: { accessToken: 'real-token' } },
    });
    expect(noUserId.ready).toBe(false);
    expect(noUserId.reason).toContain('no userId');

    const emptyUserId = evaluateCustomerVerifyGate({
      status: 200,
      payload: { success: true, data: { accessToken: 'real-token', userId: '   ' } },
    });
    expect(emptyUserId.ready).toBe(false);
    expect(emptyUserId.reason).toContain('no userId');
  });

  it('reports non-200 verify responses with the backend error code when present', () => {
    const withCode = evaluateCustomerVerifyGate({
      status: 400,
      payload: { success: false, errorCode: 'AUTH_013' },
    });
    expect(withCode.ready).toBe(false);
    expect(withCode.reason).toContain('HTTP 400 AUTH_013');
    expect(withCode.reason).toContain('NEXTTURN_LIVE_OTP_CODE');

    const withoutCode = evaluateCustomerVerifyGate({ status: 503, payload: null });
    expect(withoutCode.reason).toContain('HTTP 503');
  });
});

describe('evaluatePublicTicketGateReasons', () => {
  it('returns only the opt-in reason when live E2E is disabled', () => {
    expect(
      evaluatePublicTicketGateReasons({
        env: {},
        preflight: null,
        backendCapability: null,
        ticketCode: '',
      })
    ).toEqual([LIVE_E2E_OPT_IN_REASON]);
  });

  it('requires a successful preflight and backend capability probe', () => {
    expect(
      evaluatePublicTicketGateReasons({
        env: OPT_IN_ENV,
        preflight: null,
        backendCapability: null,
        ticketCode: 'C-001',
      })
    ).toEqual([LIVE_PREFLIGHT_NOT_RUN_REASON]);

    const failed = evaluatePublicTicketGateReasons({
      env: OPT_IN_ENV,
      preflight: failedPreflight(),
      backendCapability: null,
      ticketCode: 'C-001',
    });
    expect(failed.join(' ')).toContain(':8080 is unreachable');

    const noCapability = evaluatePublicTicketGateReasons({
      env: OPT_IN_ENV,
      preflight: successfulPreflight(),
      backendCapability: null,
      ticketCode: 'C-001',
    });
    expect(noCapability).toEqual([BACKEND_CAPABILITY_NOT_RUN_REASON]);

    const capabilityBlocked = evaluatePublicTicketGateReasons({
      env: OPT_IN_ENV,
      preflight: successfulPreflight(),
      backendCapability: { ready: false, reason: 'old backend' },
      ticketCode: 'C-001',
    });
    expect(capabilityBlocked).toEqual(['old backend']);
  });

  it('requires NEXTTURN_LIVE_TICKET_CODE and passes when every gate is ready', () => {
    expect(
      evaluatePublicTicketGateReasons({
        env: OPT_IN_ENV,
        preflight: successfulPreflight(),
        backendCapability: READY_GATE,
        ticketCode: '  ',
      })
    ).toEqual([LIVE_TICKET_CODE_MISSING_REASON]);

    expect(
      evaluatePublicTicketGateReasons({
        env: OPT_IN_ENV,
        preflight: successfulPreflight(),
        backendCapability: READY_GATE,
        ticketCode: 'C-001',
      })
    ).toEqual([]);
  });
});

describe('evaluateCustomer gate reasons', () => {
  it('requires NEXTTURN_LIVE_EMAIL for OTP issuance', () => {
    expect(
      evaluateCustomerOtpIssueGateReasons({
        env: OPT_IN_ENV,
        preflight: successfulPreflight(),
        backendCapability: READY_GATE,
        email: ' ',
      })
    ).toEqual([LIVE_EMAIL_MISSING_REASON]);

    expect(
      evaluateCustomerOtpIssueGateReasons({
        env: OPT_IN_ENV,
        preflight: successfulPreflight(),
        backendCapability: READY_GATE,
        email: 'customer@example.com',
      })
    ).toEqual([]);
  });

  it('requires OTP code and a 10-digit phone for booking and reschedule', () => {
    const baseInput = {
      env: OPT_IN_ENV,
      preflight: successfulPreflight(),
      backendCapability: READY_GATE,
      email: 'customer@example.com',
      customerPhone: '0901234567',
    };

    expect(
      evaluateCustomerBookingGateReasons({ ...baseInput, otpCode: '', customerPhone: '123' })
    ).toEqual([LIVE_OTP_CODE_MISSING_REASON, LIVE_CUSTOMER_PHONE_MISSING_REASON]);

    expect(evaluateCustomerBookingGateReasons({ ...baseInput, otpCode: '123456' })).toEqual([]);
  });

  it('returns only opt-in diagnostics when the live profile is disabled', () => {
    expect(
      evaluateCustomerBookingGateReasons({
        env: {},
        preflight: null,
        backendCapability: null,
        email: '',
        otpCode: '',
        customerPhone: '',
      })
    ).toEqual([LIVE_E2E_OPT_IN_REASON]);
  });

  it('includes reachability blockers before credential blockers', () => {
    const reasons = evaluateCustomerBookingGateReasons({
      env: OPT_IN_ENV,
      preflight: failedPreflight(),
      backendCapability: null,
      email: '',
      otpCode: '',
      customerPhone: '',
    });
    expect(reasons.join(' ')).toContain(':8080 is unreachable');
    expect(reasons).toContain(LIVE_EMAIL_MISSING_REASON);
    expect(reasons).toContain(LIVE_OTP_CODE_MISSING_REASON);
    expect(reasons).toContain(LIVE_CUSTOMER_PHONE_MISSING_REASON);
  });
});

describe('buildMissingServicePointContractReason', () => {
  it('names availableServicePointIds as the missing backend gate', () => {
    const reason = buildMissingServicePointContractReason();
    expect(reason).toContain('availableServicePointIds[]');
    expect(reason).toContain('nextturn-dev');
  });
});
