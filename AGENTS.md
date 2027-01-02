# AGENTS.md

Instructions for contributors and coding agents working in `UIT-NextTurn/frontend`.

## Package Manager & Dependencies

- Use `pnpm` (v12+; exact version pinned via `packageManager` in `package.json` for Corepack and CI) and keep dependency installation deterministic:

```bash
pnpm install --frozen-lockfile
```

- Native package build allowances (`@parcel/watcher`, `sharp`, `unrs-resolver`) are configured in `pnpm-workspace.yaml` — preserve them when updating dependencies.

## Local CI Verification Commands

Run the same checks executed by `.github/workflows/ci.yml` before pushing or opening a pull request:

```bash
pnpm lint
pnpm typecheck
CI=true pnpm test --coverage
pnpm build
CI=true pnpm test:e2e
```

On Windows PowerShell 7:

```powershell
pnpm lint
pnpm typecheck
$env:CI = 'true'; pnpm test --coverage
pnpm build
$env:CI = 'true'; pnpm test:e2e
```

### Important Command Notes

- **Jest coverage flag syntax (`pnpm` v12+):** Always run `pnpm test --coverage` rather than `pnpm test -- --coverage`. In `pnpm` v12+, `--` is forwarded literally to Jest as a test-path filter and causes 0 tests to match.
- **Playwright E2E prerequisites:** `pnpm test:e2e` runs the 9 offline mocked-BFF specs in `e2e/` using `e2e/support/e2e-harness.ts`, which spawns `next start` against an in-process mock backend. Run `pnpm build` first so `.next/` exists, and ensure Chromium is installed (`pnpm exec playwright install --with-deps chromium` on Linux or `pnpm exec playwright install chromium` on macOS/Windows).
- **Offline E2E only in CI:** Never run live staging or local-Caddy commands (`pnpm test:e2e:live`, `pnpm preflight:live`, `pnpm smoke:lobby`) in CI or without explicit opt-in.
- **Stale Next.js type declarations:** If `pnpm typecheck` reports stale `.next/types/` errors after moving or renaming App Router route files, clear the generated directory (`rm -rf .next/types && pnpm typecheck`).

## Guardrails

- Do not weaken or bypass ESLint (`eslint.config.mjs`) or Prettier (`.prettierrc.json`) checks enforced by `pnpm lint`.
- Do not lower the 80% global Jest coverage thresholds (branches, functions, lines, statements) in `jest.config.ts`.
- Do not remove `forbidOnly`, retries, or single-worker CI settings in `playwright.config.ts`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
