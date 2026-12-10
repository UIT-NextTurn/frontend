---
status: accepted
---

# Use Same-Origin Browser-Native EventSource for the Four SSE Streams

The four backend SSE streams are consumed with native browser `EventSource` from the same origin as the Next.js frontend, not through a streaming Next.js BFF proxy. This is a deliberate exception to ADR-0001 for exactly four GET routes; all other backend traffic remains BFF-only.

## Context

The backend exposes four long-lived streams: Lobby Display, Public Queue Ticket, Tenant Dashboard, and Platform Dashboard. Native `EventSource` cannot attach `Authorization` or `X-Tenant-Code` headers. The backend now supports an HttpOnly `nt_stream_session` cookie for dashboard streams, `retry: 3000`, 20-second heartbeats, ordered `Last-Event-ID` replay, explicit reset snapshots (`COLD_START`, `REPLAY_GAP`, `SERVER_RESTART`, `CHANNEL_EVICTED`, `WORK_DATE_ROLLOVER`), and terminal `204 No Content`.

ADR-0001 routes browser-to-backend traffic through Next.js Route Handlers. A streaming BFF proxy adds another hop and requires explicit forwarding of frames, replay cursors, cookies, and disconnect cancellation; it also duplicates reconnection logic across the proxy boundary. The production Caddy topology serves the frontend and `/api/*` from one host, so the browser sees `Sec-Fetch-Site: same-origin` and the `SameSite=Lax` cookie is sent over plain HTTP in development.

## Decision

- The browser uses native `EventSource` for exactly four stream GET routes, with one connection per active stream subscription against the same origin.
- The BFF owns the dashboard bootstrap: it mints the 30-second single-use `streamToken` with the staff Bearer JWT, exchanges it for `nt_stream_session` with the JSON body, and forwards `Set-Cookie`. The browser never sees the token. The BFF route is not a stream proxy.
- Dashboard streams use `new EventSource(url, { withCredentials: true })`; public streams use the same-origin URL with `tenantCode` and the ticket code.
- Recovery keys off `EventSource.readyState`: `CONNECTING` is left to the browser's native reconnect; dashboard `CLOSED` triggers one BFF bootstrap with three exponential-backoff retries on network or `5XX`, one `Retry-After`-honoring retry on `429`, and no retry on `401` or `403`. The client never fetches a stream URL to probe its HTTP status.
- A dashboard failure episode permits up to three automatic bootstrap cycles, with at most one automatic cycle every 60 seconds. Exhausted first and second cycles settle to `lost` and wait 60 seconds before the next cycle; the third exhausted cycle requires `Làm mới`. `401` routes to `/login`; `403` and all other `4XX` responses except `429` stop automatic recovery immediately. `onopen` or manual `Làm mới` resets the cycle counter and invalidates pending automatic timers and stale bootstrap completions so they cannot replace a newer connection.
- An unexpected Public Queue Ticket `CLOSED` triggers one REST snapshot. A terminal snapshot stops the stream; an active snapshot permits one reconnect with `lastEventId=<cursor>` appended to the existing stream URL when a cursor exists, or a cold start without that parameter when the cursor is empty; a failed snapshot or second unexpected `CLOSED` settles to `lost` with `Làm mới`.
- A reset snapshot replaces the channel state wholesale; the client never merges a reset with prior state and never refetches REST on reset.
- No automatic REST polling. Lobby Display recreates the `EventSource` after 1 s, 2 s, and 4 s, then retries every 60 seconds indefinitely in `lost`; dashboards and the public ticket page expose manual `Làm mới` after the retry budget is exhausted.
- Local development uses a dev-only `/api/v1/:path*` rewrite with `compress: false`; SSE acceptance and Playwright E2E use a local Caddy profile with `flush_interval -1`. `next start` plus rewrite is not a supported SSE topology.
- The user-facing connection badge uses only `Đang đồng bộ` and `Mất kết nối`. An `error` enters `reconnecting` and starts a five-second grace timer if one is not already running, preserving the previous badge during the grace period; subsequent errors do not restart it. No `onopen` within five seconds renders `Mất kết nối`, while `onopen` renders `Đang đồng bộ`. `lost` also renders `Mất kết nối`; dashboards and Public Queue Ticket expose `Làm mới`, while Lobby Display continues automatic SSE recovery without a manual action.

## Considered Options

- **Same-origin browser-native EventSource (Chosen):** One origin, native reconnect and `Last-Event-ID`, no streaming proxy.
- **Streaming Next.js BFF proxy:** Gives the BFF full control of headers and auth, but risks buffering SSE, duplicates replay semantics, and requires explicit cursor forwarding and disconnect cancellation.
- **Cross-site browser EventSource with `SameSite=None; Secure`:** Requires HTTPS in development and an explicit CORS allow-list; rejected in favor of the single-host Caddy topology.

## Consequences

- ADR-0001 is partially superseded for the four stream GETs only; the dashboard session exchange and all other backend traffic stay behind the BFF.
- The browser depends on Caddy excluding the four SSE routes from compression and flushing each frame immediately. Until that lands, SSE is verified only directly against the backend.
- The deployment must stay at one backend replica until Valkey Pub/Sub fan-out and shared replay ship.
- The dashboard stream cookie is a single browser-wide `nt_stream_session`; one dashboard Tenant per browser profile is the supported configuration.
- Backend rate limits remain a scale risk: every 429 limit is fixed by the backend deployment and cannot be changed by the frontend at runtime, including the `Retry-After: 5` value, the 10-opens/user/minute dashboard limit, and the per-Tenant 1,000-connection cap with no Lobby priority. These are recorded as backend follow-ups, not frontend workarounds.
