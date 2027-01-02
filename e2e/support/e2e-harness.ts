import { type ChildProcess, spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import net from 'node:net';

import { createMockAuthRoutes } from './mock-auth-routes';
import type {
  E2eServerHandle,
  MockBackendState,
  MockLobbyDisplayRecord,
  MockServiceRecord,
  MockWidgetConfigRecord,
  StartE2eServersOptions,
} from './mock-backend-types';
import { createMockPublicRoutes } from './mock-public-routes';
import { createMockSseHub } from './mock-sse-hub';

export type {
  E2eServerHandle,
  MockAppointmentRecord,
  MockBackendState,
  MockCalendarSettings,
  MockLobbyDisplayRecord,
  MockLobbyTicketRecord,
  MockPublicTicketRecord,
  MockReceptionPointRecord,
  MockRouteContext,
  MockRouteHandler,
  MockServiceRecord,
  MockSpecialistRecord,
  MockWidgetConfigRecord,
  MockWidgetDomainRecord,
  StartE2eServersOptions,
} from './mock-backend-types';

export const E2E_CUSTOMER_SESSION_SECRET = 'v1:11111111111111111111111111111111';
export const E2E_WIDGET_API_KEY = 'nt_pub_pk_alpha_e2e';
export const E2E_WIDGET_SECRET_KEY = 'nt_sec_pk_alpha_e2e_secret_0123456789';
export const E2E_WIDGET_HOST_ORIGIN = 'https://portal.business.vn';

function createDefaultServices(): MockServiceRecord[] {
  return [
    {
      id: 'svc-1',
      serviceCode: 'SVC-0001',
      serviceName: 'Khám tổng quát',
      standardDuration: 30,
      price: 200000,
      status: 'ACTIVE',
    },
  ];
}

function createEmptyLobbyDisplay(): MockLobbyDisplayRecord {
  return {
    tenantCode: 'pk-alpha',
    workDate: new Date().toISOString().slice(0, 10),
    callingTickets: [],
    servingTickets: [],
    generatedAt: new Date().toISOString(),
  };
}

function createDefaultWidgetConfigs(): Map<string, MockWidgetConfigRecord> {
  return new Map([
    [
      'pk-alpha',
      {
        tenantId: 't-alpha',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        widgetApiKey: E2E_WIDGET_API_KEY,
        widgetSecretKey: E2E_WIDGET_SECRET_KEY,
        domains: [
          {
            id: 'dom-alpha-1',
            domainName: E2E_WIDGET_HOST_ORIGIN,
            normalizedOrigin: E2E_WIDGET_HOST_ORIGIN,
            createdAt: '2026-12-01T08:00:00Z',
          },
        ],
      },
    ],
  ]);
}

function createInitialMockState(): MockBackendState {
  return {
    platformAdminOutage: false,
    tokenExchangeCalls: 0,
    refreshCalls: 0,
    logoutCalls: 0,
    widgetSsoCalls: 0,
    widgetSsoPayloads: [],
    widgetConfigs: createDefaultWidgetConfigs(),
    usedWidgetNonces: new Set(),
    appointments: new Map(),
    appointmentSeq: 0,
    services: createDefaultServices(),
    calendarSettings: {
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 12,
      timeZone: 'UTC',
    },
    specialists: [],
    slotServicePointMap: {},
    noSlotDates: new Set(),
    allowTodaySlots: false,
    otpSendCalls: [],
    otpVerifyCalls: [],
    holdCalls: [],
    releaseCalls: [],
    createAppointmentCalls: [],
    appointmentLookupFailCodes: new Set(),
    appointmentLookupCalls: [],
    feedbackForms: new Map(),
    feedbackFailures: new Map(),
    feedbackSubmittedTokens: new Set(),
    feedbackSubmitCalls: [],
    receptionPointsByToken: new Map(),
    expiredCheckInSubmitTokens: new Set(),
    walkInDuplicatePhones: new Map(),
    walkInCheckInCalls: [],
    appointmentCheckInCalls: [],
    appointmentCheckInFailure: null,
    tickets: new Map(),
    ticketSeq: 0,
    ticketRecoverByPhone: new Map(),
    lobbyDisplay: createEmptyLobbyDisplay(),
    ticketStreamReturn204: new Set(),
    ticketStreamConnectCounts: new Map(),
    ticketSnapshotFetchCounts: new Map(),
    lobbyStreamConnectCount: 0,
    tenantDashboardInitialEvent: null,
    tenantDashboardStreamConnectCount: 0,
  };
}

function resetMockState(state: MockBackendState): void {
  state.platformAdminOutage = false;
  state.tokenExchangeCalls = 0;
  state.refreshCalls = 0;
  state.logoutCalls = 0;
  state.widgetSsoCalls = 0;
  state.widgetSsoPayloads = [];
  state.widgetConfigs = createDefaultWidgetConfigs();
  state.usedWidgetNonces.clear();
  state.appointments.clear();
  state.appointmentSeq = 0;
  state.services = createDefaultServices();
  state.calendarSettings = {
    minLeadTimeHours: 2,
    maxAdvanceBookingDays: 14,
    cancellationDeadlineHours: 12,
    timeZone: 'UTC',
  };
  state.specialists = [];
  state.slotServicePointMap = {};
  state.noSlotDates.clear();
  state.allowTodaySlots = false;
  state.otpSendCalls = [];
  state.otpVerifyCalls = [];
  state.holdCalls = [];
  state.releaseCalls = [];
  state.createAppointmentCalls = [];
  state.appointmentLookupFailCodes.clear();
  state.appointmentLookupCalls = [];
  state.feedbackForms.clear();
  state.feedbackFailures.clear();
  state.feedbackSubmittedTokens.clear();
  state.feedbackSubmitCalls = [];
  state.receptionPointsByToken.clear();
  state.expiredCheckInSubmitTokens.clear();
  state.walkInDuplicatePhones.clear();
  state.walkInCheckInCalls = [];
  state.appointmentCheckInCalls = [];
  state.appointmentCheckInFailure = null;
  state.tickets.clear();
  state.ticketSeq = 0;
  state.ticketRecoverByPhone.clear();
  state.lobbyDisplay = createEmptyLobbyDisplay();
  state.ticketStreamReturn204.clear();
  state.ticketStreamConnectCounts.clear();
  state.ticketSnapshotFetchCounts.clear();
  state.lobbyStreamConnectCount = 0;
  state.tenantDashboardInitialEvent = null;
  state.tenantDashboardStreamConnectCount = 0;
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Failed to allocate free port.'));
        return;
      }

      const selectedPort = address.port;
      server.close((closeErr) => {
        if (closeErr) {
          reject(closeErr);
          return;
        }
        resolve(selectedPort);
      });
    });
  });
}

function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) {
        resolve({});
        return;
      }

      try {
        const parsed: unknown = JSON.parse(text);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          resolve(Object.fromEntries(Object.entries(parsed)));
          return;
        }
        resolve({});
      } catch {
        resolve({});
      }
    });
  });
}

function writeJson(response: ServerResponse, status: number, payload: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(payload));
}

async function waitForHealth(
  baseUrl: string,
  getServerLogs: () => string,
  timeoutMs = 20000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        return;
      }
    } catch {
      // Retry until Next.js server binds and serves health probe.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Timed out waiting for Next.js server at ${baseUrl}. Logs:\n${getServerLogs()}`);
}

/**
 * Signs an 8-field Business Widget SSO payload using the E2E Widget Secret Key.
 */
export function signE2eWidgetSsoPayload(
  options: {
    originDomain?: string;
    externalMemberId?: string;
    email?: string;
    phoneNumber?: string;
    fullName?: string;
    timestamp?: number;
    nonce?: string;
  } = {}
): Record<string, unknown> {
  const email = (options.email ?? 'khach.widget@example.com').trim().toLowerCase();
  const phoneNumber = (options.phoneNumber ?? '0901234567').trim();
  const fullName = (options.fullName ?? 'Nguyễn Văn Khách').trim();
  const externalMemberId = (options.externalMemberId ?? 'MEM-E2E-1').trim();
  const originDomain = options.originDomain ?? E2E_WIDGET_HOST_ORIGIN;
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const nonce = options.nonce ?? randomBytes(16).toString('hex');

  const canonical = [
    E2E_WIDGET_API_KEY,
    externalMemberId,
    email,
    phoneNumber,
    fullName,
    String(timestamp),
    originDomain,
    nonce,
  ].join('|');

  const signature = createHmac('sha256', Buffer.from(E2E_WIDGET_SECRET_KEY, 'utf8'))
    .update(canonical, 'utf8')
    .digest('hex');

  return {
    widgetApiKey: E2E_WIDGET_API_KEY,
    externalMemberId,
    email,
    phoneNumber,
    fullName,
    timestamp,
    originDomain,
    nonce,
    signature,
  };
}

function forwardHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  targetPort: number,
  extraHeaders: Record<string, string>
): void {
  const forwardHeaders: http.OutgoingHttpHeaders = {
    ...request.headers,
    ...extraHeaders,
  };

  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: targetPort,
      path: request.url ?? '/',
      method: request.method ?? 'GET',
      headers: forwardHeaders,
    },
    (proxyRes) => {
      const statusCode = proxyRes.statusCode ?? 502;
      response.writeHead(statusCode, proxyRes.headers);
      if (proxyRes.headers['content-type']?.includes('text/event-stream')) {
        response.flushHeaders();
      }
      proxyRes.pipe(response);
    }
  );

  proxyReq.on('error', () => {
    if (!response.headersSent) {
      response.writeHead(502, { 'Content-Type': 'application/json' });
      response.end(
        JSON.stringify({ success: false, errorCode: 'SYS_001', message: 'Bad Gateway' })
      );
      return;
    }
    if (!response.writableEnded) {
      response.end();
    }
  });

  response.on('close', () => {
    if (!response.writableEnded && !proxyReq.destroyed) {
      proxyReq.destroy();
    }
  });

  request.pipe(proxyReq);
}

/**
 * Starts isolated mock backend HTTP server, production Next.js server, and a
 * same-origin reverse proxy gateway routing `/api/v1/*` (including native SSE)
 * directly to the mock backend while forwarding all other paths to Next.js.
 */
export async function startE2eServers(
  options: StartE2eServersOptions = {}
): Promise<E2eServerHandle> {
  const state = createInitialMockState();
  const sse = createMockSseHub();
  const routeHandlers = [
    ...createMockAuthRoutes(),
    ...createMockPublicRoutes(E2E_WIDGET_API_KEY),
    ...(options.extraRouteHandlers ?? []),
  ];

  let mockUrl = '';
  let resetEpoch = 1;

  const mockServer = http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    const pathName = requestUrl.pathname;

    for (const handler of routeHandlers) {
      const handled = await handler({
        request,
        response,
        requestUrl,
        pathName,
        mockUrl,
        state,
        sse,
        readJsonBody,
        writeJson,
      });
      if (handled) {
        return;
      }
    }

    writeJson(response, 404, { success: false, errorCode: 'NOT_FOUND', message: 'Not found' });
  });

  await new Promise<void>((resolve, reject) => {
    mockServer.on('error', reject);
    mockServer.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const mockAddress = mockServer.address();
  if (!mockAddress || typeof mockAddress === 'string') {
    mockServer.close();
    throw new Error('Failed to bind mock backend server port.');
  }
  const mockPort = mockAddress.port;
  mockUrl = `http://127.0.0.1:${mockPort}`;

  const nextPort = await allocateFreePort();
  const nextBaseUrl = `http://127.0.0.1:${nextPort}`;
  const nextBinPath = require.resolve('next/dist/bin/next');

  const nextProcess: ChildProcess = spawn(
    process.execPath,
    [nextBinPath, 'start', '-p', String(nextPort), '-H', '127.0.0.1'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NEXTTURN_BACKEND_URL: mockUrl,
        CUSTOMER_SESSION_SECRET: process.env.CUSTOMER_SESSION_SECRET ?? E2E_CUSTOMER_SESSION_SECRET,
        ...(options.env ?? {}),
      },
      stdio: 'pipe',
    }
  );

  let serverLogs = '';
  nextProcess.stdout?.on('data', (chunk: Buffer) => {
    serverLogs += chunk.toString('utf8');
  });
  nextProcess.stderr?.on('data', (chunk: Buffer) => {
    serverLogs += chunk.toString('utf8');
  });

  try {
    await waitForHealth(nextBaseUrl, () => serverLogs);
  } catch (error) {
    nextProcess.kill();
    await new Promise<void>((resolve) => {
      mockServer.close(() => resolve());
    });
    throw error;
  }

  let gatewayPort = 0;
  const gatewayServer = http.createServer((request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://localhost');
    const isDirectBackendApi = requestUrl.pathname.startsWith('/api/v1/');
    const syntheticIp = `10.0.${Math.floor(resetEpoch / 250)}.${(resetEpoch % 250) + 1}`;
    const incomingForwardedHost = request.headers['x-forwarded-host'];
    const incomingForwardedProto = request.headers['x-forwarded-proto'];

    if (isDirectBackendApi) {
      forwardHttpRequest(request, response, mockPort, {
        'x-forwarded-for': syntheticIp,
      });
      return;
    }

    const extraHeaders: Record<string, string> = {
      'x-forwarded-for': syntheticIp,
      'x-forwarded-host':
        typeof incomingForwardedHost === 'string' && incomingForwardedHost.trim().length > 0
          ? incomingForwardedHost
          : `127.0.0.1:${gatewayPort}`,
      'x-forwarded-proto':
        typeof incomingForwardedProto === 'string' && incomingForwardedProto.trim().length > 0
          ? incomingForwardedProto
          : 'http',
    };

    forwardHttpRequest(request, response, nextPort, extraHeaders);
  });

  await new Promise<void>((resolve, reject) => {
    gatewayServer.on('error', reject);
    gatewayServer.listen(0, '127.0.0.1', () => {
      resolve();
    });
  });

  const gatewayAddress = gatewayServer.address();
  if (!gatewayAddress || typeof gatewayAddress === 'string') {
    gatewayServer.close();
    nextProcess.kill();
    await new Promise<void>((resolve) => {
      mockServer.close(() => resolve());
    });
    throw new Error('Failed to bind E2E gateway port.');
  }
  gatewayPort = gatewayAddress.port;
  const baseUrl = `http://127.0.0.1:${gatewayPort}`;

  return {
    baseUrl,
    mockUrl,
    state,
    sse: {
      emitLobbyEvent: (eventName, display) => sse.emitLobbyEvent(eventName, display, state),
      emitTenantDashboardEvent: (eventName, payload) =>
        sse.emitTenantDashboardEvent(eventName, payload),
      emitTicketEvent: (ticketCode, eventName, patch) =>
        sse.emitTicketEvent(ticketCode, eventName, patch, state),
      closeTicketStreams: (ticketCode) => sse.closeTicketStreams(ticketCode),
      waitForLobbyClient: (timeoutMs) => sse.waitForLobbyClient(timeoutMs),
      waitForTenantDashboardClient: (timeoutMs) => sse.waitForTenantDashboardClient(timeoutMs),
      waitForTicketClient: (ticketCode, timeoutMs) =>
        sse.waitForTicketClient(ticketCode, timeoutMs),
      getLobbyClientCount: () => sse.getLobbyClientCount(),
      getTenantDashboardClientCount: () => sse.getTenantDashboardClientCount(),
      getTicketClientCount: (ticketCode) => sse.getTicketClientCount(ticketCode),
    },
    resetState: () => {
      resetEpoch += 1;
      sse.closeAll();
      resetMockState(state);
    },
    stop: async () => {
      sse.closeAll();
      if (!nextProcess.killed) {
        nextProcess.kill();
      }
      await Promise.all([
        new Promise<void>((resolve) => {
          gatewayServer.close(() => resolve());
        }),
        new Promise<void>((resolve) => {
          mockServer.close(() => resolve());
        }),
      ]);
    },
  };
}
