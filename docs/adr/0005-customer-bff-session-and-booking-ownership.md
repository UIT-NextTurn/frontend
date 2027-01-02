---
status: accepted
---

# BFF-Owned Multi-Tenant Customer Session and Booking Ownership

NextTurn isolates Customer authentication and Appointment ownership inside the Next.js Backend-for-Frontend (BFF) layer using a partitioned, Hash-based message authentication code (HMAC) signed `nt_customer_session_meta` cookie (`sessionsByTenant[tenantCode]`), strict Email One-time password (OTP) verification, a device-local ledger scoped by `ledgerScope`, a delegated 15-minute `nt_booking_contact` assertion, bounded in-process rate limiting, direct 8-field Widget Single sign-on (SSO) pass-through backed by database-stored Widget configuration and backend Valkey nonce replay verification, and a strict ban on calling `/api/v1/appointments/my` or `/api/v1/appointments`.

## Context

Inspection of the Java backend revealed four constraints that make backend-issued Customer tokens unsafe as a booking ownership boundary. First, `POST /api/v1/public/appointments` ignores Bearer tokens, so `user_id` remains null and `GET /api/v1/appointments/my` returns an empty list. Second, `GET /api/v1/appointments` and `GET /api/v1/tickets` expose every Tenant Appointment and Queue Ticket to any `END_USER` without per-Customer filtering. Third, `central__users` is global without a `tenant_id`, and `POST /api/v1/auth/customer/otp/verify` and `POST /api/v1/auth/customer/widget/sso` return Keycloak `client_credentials` tokens or `mock-keycloak-*` placeholder strings when the backend service-account path is unavailable. Fourth, the backend has no SMS delivery path for Phone OTP, no rate limits on public lookup or mutation endpoints, and no nonce replay cache on Widget Single sign-on (SSO) payloads.

## Multi-Tenant Customer session storage

The BFF stores active Customer sessions partitioned by `tenantCode` inside one HMAC-SHA256 signed `nt_customer_session_meta` cookie (`httpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`) so signing in at Tenant B preserves an existing session at Tenant A while keeping authentication isolated per Tenant.

```text
sessionsByTenant[tenantCode] = {
  v, userId, tenantCode, ledgerScope,
  verifiedEmail, claimedPhone?, source: "otp",
  issuedAt, expiresAt
}
// ledgerScope = HMAC-SHA256(activeSecret, "nt.ledger.v1|" + tenantCode + "|" + userId)
```

- **Key rotation:** Signed cookie payloads use `<keyId>.<payloadBase64Url>.<signatureBase64Url>` verified against `CUSTOMER_SESSION_SECRET`, which supports comma-separated key entries (`v2:<secret>,v1:<secret>`) so the first key signs new cookies while older keys continue verifying existing cookies.
- **Bounded cookie footprint:** The store caps active Tenant entries at `MAX_TENANT_SESSIONS = 8` and serialized size at `MAX_SESSION_COOKIE_BYTES = 3800` bytes, evicting the oldest `issuedAt` entry outside the active Tenant to stay below browser 4 KB cookie limits.
- **Sliding 400-day lifetime:** Successful verification or session inspection (`GET /api/auth/customer/session`) extends `expiresAt` forward by 400 days (`34,560,000` seconds) for that Tenant only.
- **Strict isolation from Tenant Staff sessions:** Customer handlers read and write only `nt_customer_session_meta`, `nt_customer_access_token`, and `nt_customer_refresh_token` in dedicated modules and never read or mutate Tenant Staff OpenID Connect (OIDC) cookies (`nt_access_token`, `nt_refresh_token`, `nt_session_meta`). The `nt_customer_access_token` and `nt_customer_refresh_token` cookies are retained solely for best-effort revocation on `POST /api/v1/auth/customer/logout` and are never exposed to client code or used for authorization.
- **Strict Email OTP and fail-closed token validation:** SMS and Phone OTP are treated as dead code and excluded from BFF routes and UI copy; `existingUser` is stripped from `POST /api/auth/customer/otp/send` responses so copy never leaks registration state. If `POST /api/v1/auth/customer/otp/verify` returns HTTP `200` with a `mock-keycloak-*` token or a blank `userId`, the BFF writes zero cookies, logs only the non-sensitive token prefix server-side, and returns `503` with `Không thể xác minh đăng nhập lúc này. Vui lòng thử lại sau.`.
- **Cross-site request forgery (CSRF) protection:** Every state-changing Customer and Widget BFF handler enforces strict matching `Origin` (honouring `X-Forwarded-Host` and `X-Forwarded-Proto`) before hitting downstream logic, returning `403` on mismatch. Because an embedded Widget runs inside a third-party Business `<iframe>` where browsers send `Sec-Fetch-Site: cross-site` (or `same-site`) alongside a matching NextTurn `Origin`, Customer and Widget BFF routes opt into accepting `same-origin`, `same-site`, or `cross-site` when `Origin` strictly matches the request origin. Tenant Staff and Platform Administrator portal routes retain strict `Sec-Fetch-Site: same-origin` enforcement.

## Device booking ledger scoping

Recent Appointments live in browser `localStorage` under `nt.ledger.v1`, partitioned strictly by the opaque `ledgerScope` returned from session inspection and OTP verification.

- **Bounded non-sensitive shape:** Each partition retains at most 20 entries and 90 days containing only `appointmentCode`, `tenantCode`, `serviceName`, `workDate`, `slotStart`, `slotEnd`, `createdAt`, and `bookedFor`, omitting QR tokens, `customerPhone`, `customerEmail`, and `appointmentId`.
- **Convenience index only:** `/<tenantSlug>/account` auto-syncs visible entries with bounded concurrency through lookup and renders `Thử đồng bộ lại` on stale fallback; every mutation still re-verifies ownership server-side through the BFF.

## Delegated booking assertion

When a Booking Customer enables `Đặt cho người khác` before selecting a Time Slot, the recipient verifies an Email OTP (which must differ from any active session email) before `Slot Holding` runs, minting a 15-minute, single-use, HMAC-signed `nt_booking_contact` assertion (`httpOnly`, `Secure` in production, `Path=/`). Because browsers drop `SameSite=Lax` cookies inside cross-site `<iframe>` embeds, embedded Widget contexts use a partitioned cross-site cookie (`SameSite=None; Secure; Partitioned`) or an equivalent in-memory/token fallback while standalone web sessions keep `SameSite=Lax`.

- **Non-mutating handoff:** Issuing or consuming `nt_booking_contact` leaves `nt_customer_session_meta` and the initiating Customer's cookies intact.
- **Recipient ownership:** The created Appointment is written to the recipient's `ledgerScope`, never to the initiating Customer's `/<tenantSlug>/account` view, and later cancel or reschedule actions require the recipient's Email OTP.

## Rate-limit persistence

Customer BFF handlers enforce per-IP, per-phone, per-code, and per-email sliding-window limits directly through a bounded in-process `InMemoryRateLimitStore` (`maxKeys = 10,000`, backed by `lru-cache`, scoped per operation so distinct routes never share buckets), returning HTTP `429` with `Retry-After` and dynamic seconds in plain Vietnamese copy.

- **Atomic multi-dimension check:** `checkRateLimits` evaluates every dimension before recording a hit so a blocked IP never consumes another Customer's phone, email, or code quota.
- **Single-replica deployment boundary:** Keeping the rate-limit store in Next.js process memory avoids adding a mandatory Valkey network dependency inside the frontend container while the deployment stays at one replica (matching [ADR-0002](0002-browser-native-sse.md)). Horizontal scaling beyond one Next.js replica will introduce an async Valkey adapter and update callers accordingly.

## Widget configuration and 8-field SSO pass-through

The BFF resolves Tenant Widget configuration (`widgetApiKey`, `hasSecret`, `allowedOrigins`) from `GET /api/v1/public/tenants/{tenantCode}/widget-config` with a short server-side TTL cache (15 to 30 seconds) and does not hold `Widget Secret Key` at runtime (retaining an optional static `WIDGET_TENANTS_CONFIG` fallback only for offline local development and tests). `POST /api/widget/[tenantSlug]/sso` validates `hostOrigin === payload.originDomain` against `allowedOrigins` and `payload.widgetApiKey === config.widgetApiKey`, then forwards the Business-signed eight-field payload (`widgetApiKey|externalMemberId|email|phoneNumber|fullName|timestamp|originDomain|nonce` and `signature`) directly to `POST /api/v1/auth/customer/widget/sso` without BFF-side HMAC re-signing or a process-local nonce cache. The backend verifies the eight-field HMAC signature and enforces single-use nonces in Valkey, returning `409 AUTH_024` on replay, which the BFF maps to `409 WIDGET_NONCE_REPLAYED`.

## Prohibited backend appointment endpoints

Customer BFF routes and browser modules must never call `GET /api/v1/appointments/my`, `GET /api/v1/customer/appointments/my`, `GET /api/v1/appointments`, or `GET /api/v1/tickets`. All Customer lookup, cancel, reschedule, and Queue Ticket recovery traffic calls `/api/v1/public/...` endpoints through the BFF, where handlers resolve `appointmentId` strictly server-side, enforce contact and session ownership, and return an indistinguishable `404` for both missing and mismatched Appointments.

## Considered options

- **Single global Customer session cookie:** Overwrites Tenant A when visiting Tenant B, forcing repeated OTP verification for multi-Tenant Customers; rejected in favor of `sessionsByTenant[tenantCode]`.
- **Direct Valkey rate-limit and nonce dependency in Next.js:** Shares counters across replicas immediately, but blocks local and standalone deployments that run Next.js without Valkey credentials (live `valkey_dev_secret` is absent from this checkout); deferred until multi-replica scaling begins, when an async Valkey adapter will replace `InMemoryRateLimitStore`.
- **Using backend `END_USER` JWTs and `/appointments/my`:** Fails when `mock-keycloak-*` tokens are emitted and reads empty history for public bookings; rejected in favor of fail-closed validation and BFF-mediated `/api/v1/public/...` ownership checks.

## Consequences

- Downstream Customer booking, delegated booking, confirmation QR reveal, cancel, reschedule, and `/account` slices share reusable CSRF (`src/lib/bff/csrf.ts`), rate-limit (`src/lib/bff/rate-limit.ts`), session (`src/lib/auth/customer-session.ts`), and `EmailOtpSheet` (`src/features/customer-auth/email-otp-sheet.tsx`) modules without touching Tenant Staff authentication.
- Accepted residual risks from backend behavior: a stolen `nt_customer_session_meta` cookie remains valid up to 400 days (no server-side revocation store in the initial single-replica release), claimed `customerPhone` remains unverified attestation until SMS OTP exists, unauthenticated `appointmentCode` plus `customerPhone` lookup and cancel remain reachable within rate limits, and in-memory rate limits reset on Next.js process restart (Widget nonce replay protection is persisted in backend Valkey).
