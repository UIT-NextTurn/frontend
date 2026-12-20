# NextTurn Frontend

Web frontend and BFF layer for the multi-tenant NextTurn queue-management and appointment-booking SaaS. See [docs/module-map.md](./docs/module-map.md) for the App Router and BFF layout, and [ADR-0001](./docs/adr/0001-nextjs-bff-proxy.md) for the proxy boundary.

## Stack

- **Language & Runtime:** TypeScript (`strict`), Node.js
- **Framework:** Next.js App Router (`src/` layout, `--webpack` dev/build on Windows) & React
- **Styling & UI:** Tailwind CSS, `shadcn/ui`, `@fontsource/be-vietnam-pro`, `@fontsource/jetbrains-mono`
- **Forms, Data & URL State:** React Hook Form + Zod, TanStack Query, `nuqs`
- **Testing & Quality:** Jest + React Testing Library, Playwright (`desktop-chromium` + `mobile-chromium`), ESLint + Prettier
- **Package Manager:** `pnpm`

## Commands (PowerShell 7)

```powershell
pnpm install
pnpm dev
pnpm lint
pnpm typecheck
$env:CI = 'true'; pnpm test --coverage
pnpm build
$env:CI = 'true'; pnpm test:e2e
```

Notes for Windows / `pnpm` v12+:

- Use `pnpm test --coverage` rather than `pnpm test -- --coverage` so `pnpm` does not pass `--` as a Jest test-path filter.
- `pnpm build` and `pnpm test:e2e` run `next build --webpack` / `next dev --webpack` (`package.json`) for Windows stability.

## Same-Origin SSE Topologies

Browser-native `EventSource` needs an unbuffered same-origin connection (ADR-0002). Two local topologies provide it:

- **Daily development** — `next dev` forwards `/api/v1/*` to `NEXTTURN_BACKEND_URL` through a development-only rewrite with `compress: false`. The rewrite is emitted only when `NODE_ENV=development`; `next start` plus rewrites is **not** a supported SSE topology, so no production build carries it.
- **Acceptance and Playwright E2E** — [caddy/local.Caddyfile](./caddy/local.Caddyfile) mirrors the production single-host layout. It routes `/api/*` to the backend except the Next.js BFF paths under `/api/auth/*`, `/api/dashboard/*`, and `/api/public/*`, excludes all four SSE stream routes from `encode zstd gzip`, and proxies backend responses with `flush_interval -1`.

Run the local acceptance profile and the skip-guarded SSE smoke:

```powershell
pnpm build
pnpm start
caddy run --config caddy/local.Caddyfile
pnpm smoke:lobby
```

`pnpm smoke:lobby` targets `NEXTTURN_LOCAL_ORIGIN` (default `http://127.0.0.1:8090`) and `NEXTTURN_SMOKE_TENANT_CODE` (default `shop-b`). It asserts Lobby `INITIAL_DISPLAY` in under 1 second and `:heartbeat` in under 25 seconds. When the local origin or backend is offline it skips explicitly. The Caddy profile accepts `NEXTTURN_CADDY_ADDR`, `NEXTTURN_BACKEND_UPSTREAM`, and `NEXTTURN_FRONTEND_UPSTREAM` overrides.

The same command also runs the Tenant Dashboard smoke when staff credentials are supplied. Set `NEXTTURN_SMOKE_STAFF_ACCESS_TOKEN` to a live staff Bearer access token and optionally `NEXTTURN_SMOKE_STAFF_TENANT_CODE` (defaults to `NEXTTURN_SMOKE_TENANT_CODE`), `NEXTTURN_SMOKE_STAFF_ROLE` (default `TENANT_ADMIN`), and the `NEXTTURN_SMOKE_STAFF_USER_ID`, `NEXTTURN_SMOKE_STAFF_EMAIL`, `NEXTTURN_SMOKE_STAFF_FULL_NAME` session metadata overrides. Without the token the test skips. The run also requires the backend `cors.allowed-origin-patterns` to include `NEXTTURN_LOCAL_ORIGIN`, and a backend build at `5a9c615` or later for the JSON-body `stream-session` exchange.

`/api/auth/*`, `/api/dashboard/*`, and `/api/public/*` are served by the Next.js BFF through the local Caddy profile; every other `/api/*` path goes to the Java backend.

## Live Staging E2E (Opt-In)

`pnpm test:e2e` keeps running the offline mocked-BFF specs under `e2e/` only and never touches `nextturn-dev.li-pomano.ts.net`. Live staging specs live under `live-e2e/`, use `playwright.live.config.ts`, and require `NEXTTURN_LIVE_E2E=1`; otherwise every live spec skips with an explicit diagnostic.

```powershell
$env:NEXTTURN_LIVE_E2E = '1'
pnpm preflight:live
pnpm test:e2e:live
```

The preflight runs `uv run --with requests` against `brain/scratch/probe_nextturn_dev.py` (override with `NEXTTURN_PROBE_SCRIPT`) and reports unreachable `nextturn-dev.li-pomano.ts.net:8080` or Keycloak `:8180` endpoints explicitly. The live profile defaults to `NEXTTURN_LIVE_BACKEND_ORIGIN=http://nextturn-dev.li-pomano.ts.net:8080` and `NEXTTURN_LIVE_TENANT_CODE=shop-b`.

Optional live fixtures: `NEXTTURN_LIVE_TICKET_CODE` (active Public Queue Ticket for ordered delta delivery), `NEXTTURN_LIVE_TERMINAL_TICKET_CODE` (COMPLETED or NO_SHOW Queue Ticket for terminal `204` closure), `NEXTTURN_LIVE_EMAIL`, `NEXTTURN_LIVE_OTP_CODE` (from an operator-supplied Valkey key `nextturn:otp:code:<email>` or test inbox, never a hardcoded or guessed credential), `NEXTTURN_LIVE_CUSTOMER_PHONE`, `NEXTTURN_LIVE_CUSTOMER_NAME`, `NEXTTURN_LIVE_SERVICE_ID`, and `NEXTTURN_LIVE_BOOKING_SEARCH_DAYS`. Live specs skip explicitly when the backend `5a9c615` capability, real Keycloak customer tokens (`mock-keycloak-*` absent), or provider-aware `availableServicePointIds[]` Time Slots are missing.

