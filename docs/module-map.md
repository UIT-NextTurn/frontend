# NextTurn Frontend Module Map

Architecture overview of the Next.js App Router BFF and authentication scaffold landed in track `scaffold_tenant_auth_20261114`. See [ADR-0001](./adr/0001-nextjs-bff-proxy.md) for the BFF security boundary and [ADR-0005](./adr/0005-customer-bff-session-and-booking-ownership.md) for the Customer session and booking ownership model.

## App Router Pages (`src/app/`)

| Route | Module | Role / Responsibility |
| --- | --- | --- |
| `/login` | `src/app/login/page.tsx` | Checks server cookies; redirects active sessions to their portal or renders the split entry viewport: a 420px Deep Pine orientation rail linking to `/register` and `/admin/login`, plus `TenantSelectionForm` (`TENANT_ADMIN` / `COUNTER_STAFF` Tenant Selection) in the Alabaster Mist form pane. |
| `/auth/callback` | `src/app/auth/callback/page.tsx` | Wraps `OidcCallbackClient` in `<Suspense>` with a StrictMode single-exchange guard; forwards `?code` to `POST /api/auth/token`, handles `?error` / missing `?code` / `AUTH_010` (`END_USER`) recovery UI, and routes strictly by server-verified `role`. |
| `/[tenantSlug]` | `src/app/[tenantSlug]/layout.tsx` | Shared Tenant route wrapper; resolves `TENANT_BRANDING` server-side and injects `--nt-tenant-brand` and `--nt-tenant-brand-contrast` as inline custom properties on the wrapper element. |
| `/[tenantSlug]` | `src/app/[tenantSlug]/page.tsx` | Customer Service discovery; resolves the verified Tenant name server-side through `GET /api/v1/auth/tenant/{tenantCode}` and renders `ServiceDiscoveryScreen`, or `DiscoveryUnavailable` when the Tenant is unknown or inactive. |
| `/[tenantSlug]/book` | `src/app/[tenantSlug]/book/page.tsx` | Three-step Service Point-first Appointment booking flow (`AppointmentBookingScreen`) supporting `?serviceId=`, `Slot Holding`, self-booking, and delegated booking. |
| `/[tenantSlug]/appointments/lookup` | `src/app/[tenantSlug]/appointments/lookup/page.tsx` | Standalone Appointment lookup surface (`AppointmentLookupExperience`) verifying `appointmentCode` and `customerPhone` to mint a 15-minute `nt_appointment_lookup_attestation`. |
| `/[tenantSlug]/appointments/[appointmentCode]` | `src/app/[tenantSlug]/appointments/[appointmentCode]/page.tsx` | Appointment confirmation, memory-only QR reveal, verification gate, and Cancel / Reschedule controls (`AppointmentConfirmationExperience`). |
| `/[tenantSlug]/account` | `src/app/[tenantSlug]/account/page.tsx` | Customer device-ledger account view (`AccountScreen`) listing locally recorded Appointments for the active Tenant session with live revalidation and inline lookup. |
| `/[tenantSlug]/feedback/[token]` | `src/app/[tenantSlug]/feedback/[token]/page.tsx` | Single-use Customer Feedback page (`FeedbackExperience`) with `referrer: 'no-referrer'` metadata. |
| `/[tenantSlug]/display` | `src/app/[tenantSlug]/display/page.tsx` | Unauthenticated waiting-room Lobby Display (`LobbyDisplayBoard`) with symmetric 50%-50% columns, 4-card 8-second paging, 3-second Signal Amber callouts, and coalesced Web Audio chimes. |
| `/[tenantSlug]/check-in` | `src/app/[tenantSlug]/check-in/page.tsx` | Mobile-first Reception Point QR check-in landing (`CheckInLandingShell`) resolving `?token=`, restoring `sessionStorage` drafts on `CHECKIN_005`, and hosting Appointment and Walk-in check-in tabs. |
| `/[tenantSlug]/tickets/[code]` | `src/app/[tenantSlug]/tickets/[code]/page.tsx` | Perforated digital Queue Ticket tracker (`PerforatedTicketView`) with live `queue-progress` SSE updates, same-day `nt.tickets.v1` recording, and transient `feedbackToken` CTA. |
| `/[tenantSlug]/tickets/recover` | `src/app/[tenantSlug]/tickets/recover/page.tsx` | Queue Ticket recovery page (`TicketRecoveryScreen`) listing same-day device tickets (`nt.tickets.v1`) first and secondary 10-digit phone lookup. |
| `/[tenantSlug]/widget` | `src/app/[tenantSlug]/widget/page.tsx` | Embeddable Widget entry route; verifies Tenant status server-side, passes only public `allowedOrigins` metadata to `WidgetShell`, and receives per-Tenant `frame-ancestors` CSP headers from `src/proxy.ts`. |
| `/[tenantSlug]/tenant` | `src/app/[tenantSlug]/tenant/page.tsx` | Server-guarded Tenant Administrator portal (`TENANT_ADMIN`); verifies session and `tenantSlug` match via `getServerSession`, rendering `PortalAccessDenied` on mismatch or `TenantPortalShell` when authorized. |
| `/[tenantSlug]/tenant/widget` | `src/app/[tenantSlug]/tenant/widget/page.tsx` | Server-guarded read-only Tenant Administrator Widget setup route (`TENANT_ADMIN`); renders `TenantWidgetSetupScreen` with `Widget Key`, normalized `allowedOrigins`, secret status, and pre-filled `<iframe>` embed markup without exposing `widgetSecretKey`. |
| `/[tenantSlug]/counter` | `src/app/[tenantSlug]/counter/page.tsx` | Server-guarded Counter Staff portal (`COUNTER_STAFF`); verifies session and `tenantSlug` match via `getServerSession`, rendering `PortalAccessDenied` or `TenantPortalShell`. |
| `/register` | `src/app/register/page.tsx` | Public Tenant Registration portal (`TenantRegistrationScreen`) with left approval timeline, right two-group form, live regex validation, and dedicated `Chờ phê duyệt` confirmation sheet. |
| `/admin` | `src/app/admin/(console)/page.tsx` | Platform Overview dashboard (`PlatformOverviewScreen`) inside `src/app/admin/(console)/layout.tsx` (`SUPERADMIN` guard + Deep Graphite/Maritime Steel `PlatformGovernanceShell`), using 60-second visible-tab refresh, zero-filled 3-series ticket chart, and derived `REJECTED` donut slice. |
| `/admin/tenants` | `src/app/admin/(console)/tenants/page.tsx` | Tenant Lifecycle, Direct Provisioning (`ENTERPRISE_QUOTA_PRESET`), Approval Orchestration (`QUOTA_ELEVATION_FAILED` retry), and Tenant Quota Drawer (`TenantLifecycleScreen`). |
| `/admin/quotas` | `src/app/admin/(console)/quotas/page.tsx` | Unpaged Platform Quota Watchboard (`QuotaWatchboardScreen`) with `nuqs` filter tabs, client-side search/sort, neutral `-1` unlimited bar, and deep-link to `/admin/tenants?tenant=<id>&drawer=quotas`. |

## BFF Route Handlers (`src/app/api/`)

All browser-originated backend requests terminate in Next.js Route Handlers so `httpOnly` tokens and upstream headers stay server-side:

- `src/app/api/health/route.ts`: Health probe endpoint (`/api/health`).
- `src/app/api/register/route.ts`: Public Tenant Registration proxy (`POST /api/v1/public/tenants/register`) stripping upstream `status: 0` body quirk and mapping `409 TENANT_010` and `400 SYS_002`.
- `src/app/api/admin/overview/route.ts`: Platform Overview proxy (`GET /api/v1/central/dashboard/overview?days=7|30|90`) gated by `requirePlatformAdminBff`.
- `src/app/api/admin/tenants/route.ts`: Platform Tenants list (`GET`, 1-based page translation, sort whitelist, `PaginatedResult<TenantMonitoringRow>`) and Direct Provisioning (`POST`, `ENTERPRISE_QUOTA_PRESET` normalization, omits `initialPassword`).
- `src/app/api/admin/tenants/[tenantId]/route.ts`: Tenant detail (`GET`) and soft-delete (`DELETE`, `409 TENANT_016` mapping).
- `src/app/api/admin/tenants/[tenantId]/approve/route.ts`: Approval orchestration chaining `approve` → `PUT .../quotas` with `ENTERPRISE_QUOTA_PRESET` and returning HTTP `200` with `warning.code = "QUOTA_ELEVATION_FAILED"` on quota failure.
- `src/app/api/admin/tenants/[tenantId]/reject/route.ts`, `suspend/route.ts`, `activate/route.ts`, `quotas/route.ts`: Lifecycle transitions and quota updates with mirrored `validateQuotaInputs` and `TENANT_012`/`TENANT_013`/`TENANT_014`/`TENANT_019`/`TENANT_020`/`SYS_005` mapping.
- `src/app/api/admin/quotas/route.ts`: Unpaged Platform Quota Watchboard proxy (`GET /api/v1/central/dashboard/quotas`).
- `src/app/api/auth/tenant/verify/route.ts`: Validates `tenantCode` requests and intentionally omits `X-Tenant-Code` when calling `POST /api/v1/auth/tenant/verify`, returning status recovery errors or tenant branding with `loginUrl`.
- `src/app/api/auth/token/route.ts`: Exchanges an OIDC authorization code through `src/lib/bff/auth-token-proxy.ts`, normalizes auth domain errors (`AUTH_003`, `AUTH_004`, `AUTH_005`, `AUTH_007`, `AUTH_008`, `AUTH_010`, `AUTH_011`), writes `httpOnly` (`SameSite=Lax`, `Path=/`, `Secure` in production) auth cookies, and clears stale cookies on terminal auth errors.
- `src/app/api/auth/refresh/route.ts`: Exchanges the refresh cookie through `src/lib/bff/auth-token-proxy.ts` and rotates or clears auth cookies.
- `src/app/api/auth/logout/route.ts`: Forwards server-side `accessToken` and `refreshToken` to backend `POST /api/v1/auth/logout` and always clears `httpOnly` session cookies.
- `src/app/api/auth/customer/otp/send/route.ts`: Enforces CSRF, strict Email OTP input, and per-IP and per-email rate limits before proxying `POST /api/v1/auth/customer/otp/send` with `X-Tenant-Code` and stripping `existingUser`.
- `src/app/api/auth/customer/otp/verify/route.ts`: Enforces CSRF and rate limits, fails closed (`503`) on `mock-keycloak-*` tokens or missing `userId`, and writes a Tenant-partitioned `nt_customer_session_meta` session isolated from Staff cookies.
- `src/app/api/auth/customer/session/route.ts`: Inspects the active Customer session (`ledgerScope`, `verifiedEmail`, `claimedPhone`, timestamps) for `?tenantCode=` without leaking tokens and slides its 400-day TTL.
- `src/app/api/auth/customer/logout/route.ts`: Signs out one Tenant (`{ tenantCode }`) or all Tenants (`{ clearAll: true }` or empty body) and clears `nt_customer_*` cookies (plus `nt_booking_contact` and `nt_appointment_lookup_attestation` on `clearAll`) without touching Staff cookies.
- `src/app/api/auth/customer/booking-contact/otp/send/route.ts`: Enforces CSRF, strict Email OTP input, and rate limits before sending a one-time OTP to a delegated booking or management contact email.
- `src/app/api/auth/customer/booking-contact/otp/verify/route.ts`: Verifies the delegated contact OTP and mints a single-use, Tenant-scoped `nt_booking_contact` assertion cookie without replacing the initiating Customer session.
- `src/app/api/dashboard/overview/bootstrap/route.ts`: Tenant Dashboard SSE bootstrap; requires a same-origin `Origin` and Tenant Staff session, derives `X-Tenant-Code` from the session, mints the 30-second `streamToken`, exchanges it through the JSON-body `stream-session` endpoint, forwards only the `nt_stream_session` `Set-Cookie`, and returns `204 no-store`. The browser never receives the token; Platform Dashboard bootstrap is intentionally absent (`ISS-009`).
- `src/app/api/public/tickets/[ticketCode]/route.ts`: Public Queue Ticket snapshot proxy used by the single-restore recovery path; validates the query `tenantCode`, calls the backend without browser or staff credentials, enforces strict PII stripping via `projectPublicTicketResponse`, and returns the JSON snapshot `no-store`.
- `src/app/api/public/[tenantSlug]/queue/display/route.ts`: Unauthenticated Lobby Display snapshot proxy deriving `X-Tenant-Code` from `[tenantSlug]` and applying `projectLobbyDisplayResponse`.
- `src/app/api/public/[tenantSlug]/tickets/recover/route.ts`: Phone-lookup Queue Ticket recovery proxy enforcing per-IP and per-phone rate limits, PII stripping, and plain Vietnamese `TICKET_009` mapping.
- `src/app/api/public/[tenantSlug]/check-in/resolve/route.ts`: Reception Point QR resolution proxy mapping `CHECKIN_005`, `CHECKIN_003`, `CHECKIN_004`, and `CHECKIN_001` to Vietnamese recovery copy.
- `src/app/api/public/[tenantSlug]/check-in/appointment/route.ts`: Appointment check-in proxy enforcing `enforceReceptionPointToken`, `assertIssuedTicketReceptionPoint`, PII stripping, and `TICKET_012`/`TICKET_013`/`CHECKIN_005` mapping.
- `src/app/api/public/[tenantSlug]/check-in/walk-in/route.ts`: Walk-in check-in proxy enforcing `enforceReceptionPointToken`, real 10-digit phone validation (blocking `0000000000`), `assertIssuedTicketReceptionPoint`, PII stripping, and `TICKET_015`/`TICKET_011`/`CHECKIN_005` mapping.
- `src/app/api/public/[tenantSlug]/services/route.ts`: Public Service catalog proxy for `/<tenantSlug>`; derives `X-Tenant-Code` from the route segment, requests page `0` with `size=100` sorted by `serviceCode`, filters `INACTIVE` Services and non-catalog fields, and returns `no-store`.
- `src/app/api/public/[tenantSlug]/calendar-settings/route.ts`: Public booking policy proxy for `/<tenantSlug>`; derives `X-Tenant-Code` from the route segment and forwards only `minLeadTimeHours`, `maxAdvanceBookingDays`, and `cancellationDeadlineHours` with `no-store`.
- `src/app/api/public/[tenantSlug]/specialists/route.ts`: Public Service Point directory proxy (`GET /api/v1/public/specialists`) returning roster availability dates and booking policy settings for Step 1.
- `src/app/api/public/[tenantSlug]/slots/route.ts`: Public Time Slot availability proxy (`GET /api/v1/public/calendar/slots`) preserving additive `availableServicePointIds`.
- `src/app/api/public/[tenantSlug]/slots/[slotId]/hold/route.ts`: Enforces CSRF, per-IP rate limiting, and active Customer session or `nt_booking_contact` assertion before acquiring a 10-minute `Slot Holding`.
- `src/app/api/public/[tenantSlug]/slots/[slotId]/release/route.ts`: Enforces CSRF and per-IP rate limiting before releasing a held Time Slot.
- `src/app/api/public/[tenantSlug]/appointments/route.ts`: Creates a confirmed Appointment (`self` or `delegated` mode), locks `customerPhone` once `claimedPhone` is bound in self-booking mode, consumes `nt_booking_contact` on delegated bookings, and mints `nt_appointment_lookup_attestation`.
- `src/app/api/public/[tenantSlug]/appointments/lookup/route.ts`: Standalone code-and-phone Appointment lookup (`POST`), strips `appointmentId` and `qrToken`, and mints `nt_appointment_lookup_attestation`.
- `src/app/api/public/[tenantSlug]/appointments/[appointmentCode]/route.ts`: Confirmation read (`GET`) authorized by matching `nt_appointment_lookup_attestation` or Customer session.
- `src/app/api/public/[tenantSlug]/appointments/[appointmentCode]/qr/route.ts`: Memory-only QR reveal (`POST`) returning `{ qrToken }` without writing cookies or storage.
- `src/app/api/public/[tenantSlug]/appointments/[appointmentCode]/cancel/route.ts`: Appointment cancellation (`POST`) with delegated ownership enforcement and dynamic `APPT_007` deadline copy.
- `src/app/api/public/[tenantSlug]/appointments/[appointmentCode]/reschedule/route.ts`: Two-tap Appointment reschedule (`PUT`) supporting preserved, replaced, or cleared Service Point selection and dynamic `APPT_007` deadline copy.
- `src/app/api/public/[tenantSlug]/feedback/[token]/route.ts`: Public Customer Feedback BFF route (`GET` form load, `POST` CSRF- and rate-limit-guarded rating submission) with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- `src/app/api/widget/[tenantSlug]/sso/route.ts`: Verifies the 8-field Business HMAC SSO payload, enforces `allowedOrigins` and 360-second single-use `(tenantCode, nonce)` replay protection, bridges the re-signed 6-field request to `POST /api/v1/auth/customer/widget/sso`, fails closed on `mock-keycloak-*` or missing `userId`, and mints `nt_widget_session` plus `ephemeralToken`.
- `src/app/api/widget/[tenantSlug]/session/route.ts`: Verifies Widget session continuity for `[tenantSlug]` using cookie-first precedence (`nt_widget_session`), falling back to `X-NextTurn-Widget-Session` only when no cookie is present, and enforcing `allowedOrigins` and `?originDomain=` binding.
- `src/app/api/widget/[tenantSlug]/logout/route.ts`: Revokes the active Widget session (`nt_widget_session` or `X-NextTurn-Widget-Session`) until natural expiration and clears `nt_widget_session` without modifying Customer OTP or Tenant Staff cookies.

## Feature Modules (`src/features/auth/`)

- `tenant-verify.schema.ts`, `tenant-selection-form.tsx`: Zod schema and interactive form for verifying `Mã cơ sở` (`tenantCode`) and starting OIDC sign-in.
- `auth-session.schema.ts`, `oidc-callback-client.tsx`: Token-exchange schemas and callback client state machine (XSS-safe error rendering, recovery actions, role-based redirect).
- `portal-guard-view.tsx`, `tenant-portal-shell.tsx`, `logout-button.tsx`: Shared `PortalAccessDenied`, Tenant Administrator authorization guard, and `Đăng xuất` button calling `POST /api/auth/logout`.
- `admin-entry-service.ts`, `admin-retry-button.tsx`: Platform Administrator OIDC entry URL lookup helper and client retry button without Tenant switching chrome.

## Feature Modules (`src/features/customer-auth/`)

- `customer-otp.schema.ts`: Client-safe Zod validation schemas and constants for strict Email OTP requests, session inspection payloads, and fail-closed Vietnamese copy.
- `customer-otp-client.ts`: Same-origin client fetch wrappers (`sendCustomerOtp`, `verifyCustomerOtp`, `inspectCustomerSession`, `logoutCustomerSession`) and typed `CustomerAuthApiError`.
- `email-otp-sheet.tsx`: Reusable, Widget-ready `EmailOtpSheet` enforcing 60-second resend cooldown, 300-second expiry, 3 verification attempts, 5-sends-per-24-hours backend cap, fail-closed `503` recovery, and `>= 44x44px` touch targets.

## Feature Modules (`src/features/tenant-admin/overview/`)

- `overview-stream.ts`: Browser-side BFF bootstrap client (`POST /api/dashboard/overview/bootstrap`, `204` means ready), stream path and event names, and the shared-engine ISS-005 §5 recovery policy (`2XX` cold restart, `401` to configurable `loginPath` default `/login`, `403` and other non-`429` `4XX` to `lost` without retry, `429` clamped `Retry-After`, `1 s`/`2 s`/`4 s` network backoff, and 3-cycle episode budget).
- `use-live-overview.ts`: React hook that performs initial REST hydration, then bootstraps the `nt_stream_session` cookie and opens one `withCredentials: true` same-origin Tenant Dashboard `EventSource` through `src/lib/sse/lifecycle.ts`.

## Feature Modules (`src/features/discovery/`)

- `tenant-profile.ts`: Server-only Tenant resolution used by `/[tenantSlug]`; validates the slug, injects `X-Tenant-Code`, keeps only `tenantCode` and `tenantName`, and maps unknown or inactive Tenants to Vietnamese recovery states.
- `discovery.schemas.ts`, `discovery-api.ts`, `use-service-discovery.ts`: Browser adapters for the two public BFF routes; the API layer re-filters `ACTIVE` Services and exposes Vietnamese-safe error messages.
- `policy.ts`, `booking-policy-banner.tsx`: Booking policy summary formatting and banner used by web and Widget presentations.
- `service-filter.ts`, `service-catalog.ts`, `service-card.tsx`, `service-discovery-list.tsx`: `nuqs` (`q`) keyword filtering, `Đặt lịch hẹn` cards with `>= 48px` primary actions, and Vietnamese empty, loading, and error states.
- `service-discovery-screen.tsx`, `discovery-unavailable.tsx`: Chrome-free discovery surface with `web` and `widget` presentation modes plus an injected `onSelectService` callback, and the full-surface Tenant recovery state.

## Feature Modules (`src/features/account/`)

- `ledger-sync.ts`, `account-ledger-card.tsx`, `account-screen.tsx`: Device-scoped Appointment ledger UI (`AccountScreen`) revalidating stored entries via `GET /api/public/[tenantSlug]/appointments/[appointmentCode]` with stale-state retry and inline lookup.

## Feature Modules (`src/features/appointments/`)

- `appointment.schema.ts`, `appointment-api.ts`: Customer-safe Appointment confirmation, lookup, QR reveal, cancel, and reschedule schemas and BFF client helpers.
- `appointment-lookup-service.ts`, `appointment-bff.ts`, `appointment-mutation-service.ts`, `lookup-attestation.ts`: Server-side lookup projection, HMAC-signed `nt_appointment_lookup_attestation` codec, delegated booking-contact ownership enforcement, and shared Cancel / Reschedule pipeline.
- `appointment-confirmation-card.tsx`, `appointment-confirmation-experience.tsx`, `appointment-qr-reveal.tsx`: Confirmation card (consuming one-time `nt.booking.banner.<code >` flags), memory-only QR reveal, and verification gate.
- `appointment-lookup-form.tsx`, `appointment-lookup-experience.tsx`, `appointment-verification-panel.tsx`, `appointment-phone-verification-form.tsx`: Standalone lookup and verification flows.
- `appointment-management-actions.tsx`, `cancel-appointment-sheet.tsx`, `reschedule-slot-picker.tsx`: Cancel confirmation sheet and two-tap Reschedule slot picker with `APPT_017` and `APPT_007` recovery.

## Feature Modules (`src/features/booking/`)

- `booking.schema.ts`, `booking-client.ts`, `booking-bff-errors.ts`, `slot-filtering.ts`: Schemas, BFF client calls, Vietnamese error mapping, and Service Point / lead-time slot filtering.
- `service-point-picker.tsx`, `booking-date-picker.tsx`, `time-slot-grid.tsx`, `hold-countdown-banner.tsx`, `slot-conflict-recovery.tsx`, `contact-details-form.tsx`, `appointment-booking-screen.tsx`: Three-step booking flow, 10-minute `Slot Holding` countdown, `409` conflict recovery, `APPT_017` Service Point recovery, and locked `claimedPhone` / `verifiedEmail` contact details.

## Feature Modules (`src/features/feedback/`)

- `feedback.schema.ts`, `feedback-errors.ts`, `feedback-ticket-summary.tsx`, `star-rating.tsx`, `criteria-tags.tsx`, `comment-field.tsx`, `feedback-confirmation-card.tsx`, `feedback-state-card.tsx`, `feedback-experience.tsx`: Single-use Customer Feedback flow with 1-5 star rating, criteria tags, optional comment, and terminal confirmation state.

## Feature Modules (`src/features/widget/`)

- `widget-protocol.ts`: Typed `nextturn.widget.v1` `postMessage` outbound and inbound contracts, target origin resolution, and booking-completion summary builder.
- `widget-session-closure.ts`: Module-private in-memory JavaScript `Map` storing `ephemeralToken` and `(tenantSlug, appointmentCode)` lookup attestation tokens when third-party cookies are blocked.
- `widget-bff-client.ts`: Credentialed Widget BFF fetch wrapper (`widgetFetch`), cookie continuity probe (`probeWidgetSessionCookie`), `401 WIDGET_SESSION_EXPIRED` silent re-handshake event bus, and `logoutWidgetSession`.
- `widget-shell.tsx`: Interactive Widget shell at `/<tenantSlug>/widget` managing the `2500 ms` retry and `8000 ms` timeout `postMessage` SSO handshake, cookie probe, inline Email OTP fallback, host logout handling, `ResizeObserver` height reporting, and in-iframe `TRK-03` discovery and booking.
- `tenant-widget-setup-screen.tsx`: Read-only Tenant Administrator Widget integration screen displaying `Widget Key`, `allowedOrigins`, secret configuration state, and copyable `<iframe>` snippet.

## Feature Modules (`src/features/lobby/`, `src/features/tickets/`, & `src/features/check-in/`)

- `src/features/lobby/`: `use-lobby-stream.ts`, `lobby-display-snapshot.ts`, `lobby-board-logic.ts` (4-card paging, newest-first calling, oldest-first serving), `lobby-chime.ts` (Web Audio unlock gate, 1.5-second coalescing, `lastEventId` ledger), and `lobby-display-board.tsx`.
- `src/features/tickets/`: `use-public-ticket-stream.ts`, `public-ticket-snapshot.ts`, `perforated-ticket-view.tsx`, and `ticket-recovery-screen.tsx`.
- `src/features/check-in/`: `check-in.types.ts`, `check-in-draft.ts` (`sessionStorage` draft persistence keyed by `receptionPointId`), `check-in-recovery-views.tsx`, `appointment-check-in-tab.tsx`, `walk-in-check-in-tab.tsx`, and `check-in-landing-shell.tsx`.

## Feature Modules (`src/features/platform/`)

- `registration.schema.ts`, `tenant-registration-screen.tsx`: Public `/register` Zod schema and two-column registration experience.
- `quota-preset.ts`, `tenant.types.ts`: Frozen `ENTERPRISE_QUOTA_PRESET`, `normalizeTenantQuotas`, `validateQuotaInputs`, and shared Platform Governance types.
- `overview-telemetry.ts`, `platform-governance-shell.tsx`, `platform-overview-screen.tsx`: Platform Governance shell, sparse-date zero-fill, derived `REJECTED` donut, and 60-second visible-tab `/admin` dashboard.
- `tenant-provisioning-modal.tsx`, `tenant-quota-drawer.tsx`, `tenant-lifecycle-dialogs.tsx`, `tenant-lifecycle-screen.tsx`, `quota-watchboard-screen.tsx`: `/admin/tenants` lifecycle management and `/admin/quotas` unpaged watchboard.

## Shared Infrastructure (`src/lib/`, `src/proxy.ts`, & `src/components/ui/`)

- `src/proxy.ts`: Next.js Proxy emitting per-Tenant `Content-Security-Policy: frame-ancestors` headers on `/<tenantSlug>/widget` and `/<tenantSlug>/appointments/[appointmentCode]` and rejecting explicit untrusted framing requests with `403 WIDGET_ORIGIN_UNTRUSTED`.
- `src/lib/env.ts`: Validated runtime environment configuration for BFF and public settings, including versioned `CUSTOMER_SESSION_SECRET` key rotation parsing.
- `src/lib/tenant/branding.ts`: Server-only `TENANT_BRANDING` parser; validates `brand` and `contrast` as one hex pair, validates `logo` independently through `isSafeHttpUrl`, and falls back to the default pair without failing a request.
- `src/lib/auth/session-cookies.ts`: Staff OIDC cookie setters and clearers and server session helpers (`getServerAuthCookies`, `getServerSession`).
- `src/lib/auth/customer-session.ts`: HMAC-signed multi-Tenant Customer session codec (`sessionsByTenant`), `ledgerScope` derivation, fail-closed `mock-keycloak-*` guard, 400-day sliding TTL, and `nt_customer_*` cookie helpers strictly isolated from Staff OIDC cookies.
- `src/lib/auth/booking-contact-assertion.ts`: HMAC-signed single-use `nt_booking_contact` assertion codec with replay protection for delegated booking and management flows.
- `src/lib/ledger/customer-ledger.ts`: Browser `localStorage` device-ledger store partitioned by `ledgerScope` and `tenantCode`.
- `src/lib/ledger/ticket-ledger.ts`: Same-day device-local Queue Ticket recovery ledger (`nt.tickets.v1`, cap 10 entries, partitioned by `tenantCode` and `workDate`).
- `src/lib/bff/reception-guard.ts`: Shared BFF Reception Point pre-flight guard (`enforceReceptionPointToken`) and post-issuance telemetry assertion (`assertIssuedTicketReceptionPoint`) for Queue Ticket issuance paths.
- `src/lib/bff/check-in-url.ts`: Shared `ReceptionQrResponse.checkInUrl` rewriter converting backend-relative paths into validated absolute `/<tenantSlug>/check-in?token=...` URLs.
- `src/lib/bff/public-projections.ts`: Strict allowlist projections stripping customer and staff PII from Lobby Display and Public Queue Ticket BFF responses.
- `src/lib/bff/csrf.ts`: Reusable same-origin `Origin` and `Sec-Fetch-Site` validation helpers (`validateCsrfHeaders`, `enforceCsrfProtection`) for state-changing BFF routes.
- `src/lib/bff/rate-limit.ts`: Reusable bounded sliding-window rate limiter (`InMemoryRateLimitStore`, `checkRateLimits`, `enforceCustomerRateLimits`, `CUSTOMER_RATE_LIMIT_POLICIES`) enforcing per-IP, per-phone, per-code, and per-email limits with dynamic `Retry-After` responses.
- `src/lib/bff/envelope.ts`: Normalized backend `{ success, errorCode, message, data, pagination? }` envelope handling and auth error catalog mapping.
- `src/lib/bff/auth-token-proxy.ts`: Shared upstream token/refresh exchange proxy used by `/api/auth/token` and `/api/auth/refresh`.
- `src/lib/utils.ts`: Tailwind class merge utility (`cn`).
- `src/lib/format/vnd.ts`: Vietnamese Dong formatter (`150.000 đ`, `Miễn phí`) shared by Customer-facing Service surfaces.
- `src/lib/widget/widget-config.ts`: Server-only DB-backed `GET /api/v1/public/tenants/{tenantCode}/widget-config` loader with short TTL cache, cache invalidation helper, and optional offline `WIDGET_TENANTS_CONFIG` fallback (`getWidgetTenantPublicConfig`, exposing `hasSecret` only).
- `src/lib/widget/widget-origin.ts`: Strict origin normalizer, allowlist matcher, and `frame-ancestors` CSP header formatter.
- `src/lib/widget/widget-signature.ts`: 8-field Business Widget SSO payload validator (`300 s` skew window) forwarding the Business-signed payload verbatim to backend HMAC and Valkey nonce replay verification.
- `src/lib/widget/widget-session.ts`: Domain-separated `nt_widget_session` (`SameSite=None; Secure; Partitioned; Path=/`, `1800 s` TTL) and `X-NextTurn-Widget-Session` signer, verifier, revocation store, and cross-Tenant-isolated server resolver (`resolveServerWidgetSessionForTenant`).
- `src/lib/widget/widget-setup.ts`: Server-only loader building non-secret Widget setup metadata and `<iframe>` snippets for `/<tenantSlug>/tenant/widget`.
- `src/components/ui/`: Reusable accessible UI primitives (`alert.tsx`, `button.tsx`, `card.tsx`).

## End-to-End Smoke Suite (`e2e/`)

- `e2e/support/e2e-harness.ts`: Test harness utilities and BFF route mocking helpers.
- `e2e/auth-smoke.spec.ts`: Playwright verification covering `desktop-chromium` and `mobile-chromium` (`375x812`) auth entry, callback, portal guards, and `/admin`.
- `e2e/widget-sso.spec.ts`: Playwright verification covering cookie-blocked Widget SSO memory fallback, reload re-handshake, `2500 ms` retry and `8000 ms` timeout timers, `NEXTTURN_WIDGET_LOGOUT`, and proxy `403`/CSP origin blocking.
- `e2e/widget-booking.spec.ts`: Playwright verification covering in-iframe booking, phone-only/email-only contact locking, `localStorage` `SecurityError` resilience, memory-mode QR reveal and cancel, `NEXTTURN_WIDGET_BOOKING_COMPLETED`, and Email OTP fallback.
