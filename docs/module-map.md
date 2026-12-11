# NextTurn Frontend Module Map

Architecture overview of the Next.js App Router BFF and authentication scaffold landed in track `scaffold_tenant_auth_20261114`. See [ADR-0001](./adr/0001-nextjs-bff-proxy.md) for the BFF security boundary.

## App Router Pages (`src/app/`)

| Route | Module | Role / Responsibility |
| --- | --- | --- |
| `/login` | `src/app/login/page.tsx` | Checks server cookies; redirects active sessions to their portal or renders the split entry viewport: a 420px Deep Pine orientation rail linking to `/register` and `/admin/login`, plus `TenantSelectionForm` (`TENANT_ADMIN` / `COUNTER_STAFF` Tenant Selection) in the Alabaster Mist form pane. |
| `/auth/callback` | `src/app/auth/callback/page.tsx` | Wraps `OidcCallbackClient` in `<Suspense>` with a StrictMode single-exchange guard; forwards `?code` to `POST /api/auth/token`, handles `?error` / missing `?code` / `AUTH_010` (`END_USER`) recovery UI, and routes strictly by server-verified `role`. |
| `/[tenantSlug]` | `src/app/[tenantSlug]/layout.tsx` | Shared Tenant route wrapper; resolves `TENANT_BRANDING` server-side and injects `--nt-tenant-brand` and `--nt-tenant-brand-contrast` as inline custom properties on the wrapper element. |
| `/[tenantSlug]` | `src/app/[tenantSlug]/page.tsx` | Customer Service discovery; resolves the verified Tenant name server-side through `GET /api/v1/auth/tenant/{tenantCode}` and renders `ServiceDiscoveryScreen`, or `DiscoveryUnavailable` when the Tenant is unknown or inactive. |
| `/[tenantSlug]/tenant` | `src/app/[tenantSlug]/tenant/page.tsx` | Server-guarded Tenant Administrator portal (`TENANT_ADMIN`); verifies session and `tenantSlug` match via `getServerSession`, rendering `PortalAccessDenied` on mismatch or `TenantPortalShell` when authorized. |
| `/[tenantSlug]/counter` | `src/app/[tenantSlug]/counter/page.tsx` | Server-guarded Counter Staff portal (`COUNTER_STAFF`); verifies session and `tenantSlug` match via `getServerSession`, rendering `PortalAccessDenied` or `TenantPortalShell`. |
| `/admin` | `src/app/admin/page.tsx` | `force-dynamic` Platform Administrator entry (`SUPERADMIN`); calls `admin-entry-service.ts` (`GET /api/v1/auth/superadmin/login-url` without `X-Tenant-Code`), renders the dark-mode placeholder (`#0B0F19` / `#111827` / `#6366F1`) with `LogoutButton`, returns `403` access-denied UI for Tenant roles, or renders `AdminRetryButton` (`Thử lại`) on upstream failure. |

## BFF Route Handlers (`src/app/api/`)

All browser-originated backend requests terminate in Next.js Route Handlers so `httpOnly` tokens and upstream headers stay server-side:

- `src/app/api/health/route.ts`: Health probe endpoint (`/api/health`).
- `src/app/api/auth/tenant/verify/route.ts`: Validates `tenantCode` requests and intentionally omits `X-Tenant-Code` when calling `POST /api/v1/auth/tenant/verify`, returning status recovery errors or tenant branding with `loginUrl`.
- `src/app/api/auth/token/route.ts`: Exchanges an OIDC authorization code through `src/lib/bff/auth-token-proxy.ts`, normalizes auth domain errors (`AUTH_003`, `AUTH_004`, `AUTH_005`, `AUTH_007`, `AUTH_008`, `AUTH_010`, `AUTH_011`), writes `httpOnly` (`SameSite=Lax`, `Path=/`, `Secure` in production) auth cookies, and clears stale cookies on terminal auth errors.
- `src/app/api/auth/refresh/route.ts`: Exchanges the refresh cookie through `src/lib/bff/auth-token-proxy.ts` and rotates or clears auth cookies.
- `src/app/api/auth/logout/route.ts`: Forwards server-side `accessToken` and `refreshToken` to backend `POST /api/v1/auth/logout` and always clears `httpOnly` session cookies.
- `src/app/api/dashboard/overview/bootstrap/route.ts`: Tenant Dashboard SSE bootstrap; requires a same-origin `Origin` and Tenant Staff session, derives `X-Tenant-Code` from the session, mints the 30-second `streamToken`, exchanges it through the JSON-body `stream-session` endpoint, forwards only the `nt_stream_session` `Set-Cookie`, and returns `204 no-store`. The browser never receives the token; Platform Dashboard bootstrap is intentionally absent (`ISS-009`).
- `src/app/api/public/tickets/[ticketCode]/route.ts`: Public Queue Ticket snapshot proxy used by the single-restore recovery path; validates the query `tenantCode`, calls the backend without browser or staff credentials, and returns the JSON snapshot `no-store`.
- `src/app/api/public/[tenantSlug]/services/route.ts`: Public Service catalog proxy for `/<tenantSlug>`; derives `X-Tenant-Code` from the route segment, requests page `0` with `size=100` sorted by `serviceCode`, filters `INACTIVE` Services and non-catalog fields, and returns `no-store`.
- `src/app/api/public/[tenantSlug]/calendar-settings/route.ts`: Public booking policy proxy for `/<tenantSlug>`; derives `X-Tenant-Code` from the route segment and forwards only `minLeadTimeHours`, `maxAdvanceBookingDays`, and `cancellationDeadlineHours` with `no-store`.

## Feature Modules (`src/features/auth/`)

- `tenant-verify.schema.ts`, `tenant-selection-form.tsx`: Zod schema and interactive form for verifying `Mã cơ sở` (`tenantCode`) and starting OIDC sign-in.
- `auth-session.schema.ts`, `oidc-callback-client.tsx`: Token-exchange schemas and callback client state machine (XSS-safe error rendering, recovery actions, role-based redirect).
- `portal-guard-view.tsx`, `tenant-portal-shell.tsx`, `logout-button.tsx`: Shared `PortalAccessDenied`, Tenant Administrator and Counter Staff portal shell, and `Đăng xuất` button calling `POST /api/auth/logout`.
- `admin-entry-service.ts`, `admin-retry-button.tsx`: Platform Administrator OIDC entry URL lookup helper and client retry button without Tenant switching chrome.

## Feature Modules (`src/features/dashboard/`)

- `tenant-dashboard-stream.ts`: Browser-side BFF bootstrap client (`POST /api/dashboard/overview/bootstrap`, `204` means ready), stream path and event names, and the shared-engine recovery policy (`2XX` cold restart, `401` to configurable `loginPath` default `/login`, `403` and other non-`429` `4XX` to `lost` without retry).
- `use-tenant-dashboard-stream.ts`: React hook that bootstraps the `nt_stream_session` cookie before opening one `withCredentials: true` same-origin Tenant Dashboard `EventSource` through `src/lib/sse/lifecycle.ts`.

## Feature Modules (`src/features/discovery/`)

- `tenant-profile.ts`: Server-only Tenant resolution used by `/[tenantSlug]`; validates the slug, injects `X-Tenant-Code`, keeps only `tenantCode` and `tenantName`, and maps unknown or inactive Tenants to Vietnamese recovery states.
- `discovery.schemas.ts`, `discovery-api.ts`, `use-service-discovery.ts`: Browser adapters for the two public BFF routes; the API layer re-filters `ACTIVE` Services and exposes Vietnamese-safe error messages.
- `policy.ts`, `booking-policy-banner.tsx`: Booking policy summary formatting and banner used by web and Widget presentations.
- `service-filter.ts`, `service-catalog.ts`, `service-card.tsx`, `service-discovery-list.tsx`: `nuqs` (`q`) keyword filtering, `Đặt lịch hẹn` cards with `>= 48px` primary actions, and Vietnamese empty, loading, and error states.
- `service-discovery-screen.tsx`, `discovery-unavailable.tsx`: Chrome-free discovery surface with `web` and `widget` presentation modes plus an injected `onSelectService` callback, and the full-surface Tenant recovery state.

## Shared Infrastructure (`src/lib/` & `src/components/ui/`)

- `src/lib/env.ts`: Validated runtime environment configuration for BFF and public settings.
- `src/lib/tenant/branding.ts`: Server-only `TENANT_BRANDING` parser; validates `brand` and `contrast` as one hex pair, validates `logo` independently through `isSafeHttpUrl`, and falls back to the default pair without failing a request.
- `src/lib/auth/session-cookies.ts`: Cookie setters/clearers and server session helpers (`getServerAuthCookies`, `getServerSession`).
- `src/lib/bff/envelope.ts`: Normalized backend `{ success, errorCode, message, data, pagination? }` envelope handling and auth error catalog mapping.
- `src/lib/bff/auth-token-proxy.ts`: Shared upstream token/refresh exchange proxy used by `/api/auth/token` and `/api/auth/refresh`.
- `src/lib/utils.ts`: Tailwind class merge utility (`cn`).
- `src/lib/format/vnd.ts`: Vietnamese Dong formatter (`150.000 đ`, `Miễn phí`) shared by Customer-facing Service surfaces.
- `src/components/ui/`: Reusable accessible UI primitives (`alert.tsx`, `button.tsx`, `card.tsx`).

## End-to-End Smoke Suite (`e2e/`)

- `e2e/support/e2e-harness.ts`: Test harness utilities and BFF route mocking helpers.
- `e2e/auth-smoke.spec.ts`: Playwright verification covering `desktop-chromium` and `mobile-chromium` (`375x812`) auth entry, callback, portal guards, and `/admin`.
