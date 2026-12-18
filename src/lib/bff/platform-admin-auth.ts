import 'server-only';

import type { NextResponse } from 'next/server';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { getServerAuthCookies } from '@/lib/auth/session-cookies';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

export interface PlatformAdminBffSuccess {
  ok: true;
  accessToken: string;
  session: AuthUserSummary;
  backendUrl: string;
}

export interface PlatformAdminBffFailure {
  ok: false;
  response: NextResponse;
}

export type PlatformAdminBffAuthResult = PlatformAdminBffSuccess | PlatformAdminBffFailure;

/**
 * Verifies that the current BFF request carries an authenticated
 * `Platform Administrator` (`SUPERADMIN`) session and a configured backend URL.
 */
export async function requirePlatformAdminBff(): Promise<PlatformAdminBffAuthResult> {
  const { accessToken, session } = await getServerAuthCookies();
  if (!accessToken || !session) {
    return {
      ok: false,
      response: buildBffErrorResponse(
        401,
        'SYS_008',
        'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
      ),
    };
  }

  if (session.primaryRole !== 'SUPERADMIN') {
    return {
      ok: false,
      response: buildBffErrorResponse(
        403,
        'SYS_009',
        'Bạn không có quyền truy cập khu vực Quản trị viên nền tảng.'
      ),
    };
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      response: buildBffErrorResponse(
        503,
        'SYS_001',
        'Hệ thống quản trị nền tảng chưa sẵn sàng. Vui lòng thử lại sau.'
      ),
    };
  }

  return {
    ok: true,
    accessToken,
    session,
    backendUrl,
  };
}
