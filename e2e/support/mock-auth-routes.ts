import type { ServerResponse } from 'node:http';

import type { MockRouteContext, MockRouteHandler } from './mock-backend-types';

function handleTenantVerify(
  tenantCode: string,
  mockUrl: string,
  response: ServerResponse,
  writeJson: MockRouteContext['writeJson']
): void {
  switch (tenantCode) {
    case 'pk-alpha':
      writeJson(response, 200, {
        success: true,
        data: {
          tenantId: 't-alpha',
          tenantCode: 'pk-alpha',
          tenantName: 'Phòng khám Alpha',
          status: 'ACTIVE',
          organisationId: 'org-alpha',
          loginUrl: `${mockUrl}/mock-keycloak/tenant?tenantCode=pk-alpha`,
          allowedRoles: ['TENANT_ADMIN', 'COUNTER_STAFF'],
        },
      });
      return;
    case 'pk-pending':
      writeJson(response, 403, {
        success: false,
        errorCode: 'AUTH_004',
        message: 'Tenant inactive. Current status: PENDING_APPROVAL',
      });
      return;
    case 'pk-suspended':
      writeJson(response, 403, {
        success: false,
        errorCode: 'AUTH_004',
        message: 'Tenant inactive. Current status: SUSPENDED',
      });
      return;
    case 'pk-rejected':
      writeJson(response, 403, {
        success: false,
        errorCode: 'AUTH_004',
        message: 'Tenant inactive. Current status: REJECTED',
      });
      return;
    case 'pk-sys002':
      writeJson(response, 400, {
        success: false,
        errorCode: 'SYS_002',
        message: 'Validation failed',
        data: {
          tenantCode: 'Mã cơ sở không hợp lệ theo quy định máy chủ.',
        },
      });
      return;
    case 'pk-unknown':
    default:
      writeJson(response, 404, {
        success: false,
        errorCode: 'AUTH_003',
        message: 'Tenant not found',
      });
  }
}

function handleTokenExchange(
  code: string,
  response: ServerResponse,
  writeJson: MockRouteContext['writeJson']
): void {
  switch (code) {
    case 'code-tenant-admin':
      writeJson(response, 200, {
        success: true,
        data: {
          accessToken: 'jwt-ta-access',
          refreshToken: 'jwt-ta-refresh',
          expiresIn: 300,
          refreshExpiresIn: 1800,
          userId: 'user-ta-1',
          email: 'admin@pk-alpha.vn',
          fullName: 'Nguyễn Văn An',
          roles: ['TENANT_ADMIN'],
          primaryRole: 'TENANT_ADMIN',
          tenantCode: 'pk-alpha',
          targetDashboardUrl: '/tenant/dashboard',
        },
      });
      return;
    case 'code-counter-staff':
      writeJson(response, 200, {
        success: true,
        data: {
          accessToken: 'jwt-cs-access',
          refreshToken: 'jwt-cs-refresh',
          expiresIn: 300,
          refreshExpiresIn: 1800,
          userId: 'user-cs-1',
          email: 'counter@pk-alpha.vn',
          fullName: 'Lê Minh',
          roles: ['COUNTER_STAFF'],
          primaryRole: 'COUNTER_STAFF',
          tenantCode: 'pk-alpha',
          targetDashboardUrl: '/staff/counter',
        },
      });
      return;
    case 'code-superadmin':
      writeJson(response, 200, {
        success: true,
        data: {
          accessToken: 'jwt-sa-access',
          refreshToken: 'jwt-sa-refresh',
          expiresIn: 300,
          refreshExpiresIn: 1800,
          userId: 'user-sa-1',
          email: 'super@nextturn.vn',
          fullName: 'Quản trị nền tảng',
          roles: ['SUPERADMIN'],
          primaryRole: 'SUPERADMIN',
          tenantCode: null,
          targetDashboardUrl: '/admin/dashboard',
        },
      });
      return;
    case 'code-end-user':
      writeJson(response, 403, {
        success: false,
        errorCode: 'AUTH_010',
        message: 'END_USER cannot access management portal',
      });
      return;
    default:
      writeJson(response, 401, {
        success: false,
        errorCode: 'AUTH_005',
        message: 'Invalid authorization code',
      });
  }
}

function handleTokenRefresh(
  refreshToken: string,
  response: ServerResponse,
  writeJson: MockRouteContext['writeJson']
): void {
  if (refreshToken === 'jwt-ta-refresh') {
    writeJson(response, 200, {
      success: true,
      data: {
        accessToken: 'jwt-ta-access-rotated',
        refreshToken: 'jwt-ta-refresh-rotated',
        expiresIn: 300,
        refreshExpiresIn: 1800,
        userId: 'user-ta-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        roles: ['TENANT_ADMIN'],
        primaryRole: 'TENANT_ADMIN',
        tenantCode: 'pk-alpha',
        targetDashboardUrl: '/tenant/dashboard',
      },
    });
    return;
  }

  writeJson(response, 401, {
    success: false,
    errorCode: 'AUTH_008',
    message: 'Invalid or expired refresh token',
  });
}

/**
 * Staff and Platform Administrator OIDC/session mock route handlers.
 */
export function createMockAuthRoutes(): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, pathName, mockUrl, state, readJsonBody, writeJson } = ctx;

      if (request.method === 'POST' && pathName === '/api/v1/auth/tenant/verify') {
        const body = await readJsonBody(request);
        const tenantCode = typeof body.tenantCode === 'string' ? body.tenantCode : '';
        handleTenantVerify(tenantCode, mockUrl, response, writeJson);
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/auth/superadmin/login-url') {
        if (state.platformAdminOutage) {
          writeJson(response, 503, {
            success: false,
            errorCode: 'AUTH_011',
            message: 'Keycloak down',
          });
          return true;
        }

        writeJson(response, 200, {
          success: true,
          data: {
            tenantId: null,
            tenantCode: null,
            tenantName: null,
            status: 'ACTIVE',
            organisationId: null,
            loginUrl: `${mockUrl}/mock-keycloak/superadmin`,
            allowedRoles: ['SUPERADMIN'],
          },
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/token') {
        state.tokenExchangeCalls += 1;
        const body = await readJsonBody(request);
        const code = typeof body.code === 'string' ? body.code : '';
        handleTokenExchange(code, response, writeJson);
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/refresh') {
        state.refreshCalls += 1;
        const body = await readJsonBody(request);
        const refreshToken = typeof body.refreshToken === 'string' ? body.refreshToken : '';
        handleTokenRefresh(refreshToken, response, writeJson);
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/auth/logout') {
        state.logoutCalls += 1;
        writeJson(response, 200, { success: true, message: 'OK' });
        return true;
      }

      if (request.method === 'GET' && pathName.startsWith('/mock-keycloak/')) {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(
          `<!doctype html><html lang="vi"><body><main><h1 data-testid="mock-keycloak">${pathName}</h1></main></body></html>`
        );
        return true;
      }

      return false;
    },
  ];
}
