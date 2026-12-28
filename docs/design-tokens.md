# Design tokens

The Civic Porcelain and Wayfinding Ink token layer lives in [`src/app/globals.css`](../src/app/globals.css). This document is the maintained reference for every `--nt-*` token. Values here must match the stylesheet exactly; `src/lib/design-tokens.test.ts` fails when the two drift.

## Bridge rule

Static design tokens live directly in the Tailwind CSS v4 `@theme` block with literal values under the Tailwind namespaces:

- Colors use `--color-nt-*`, which generates utilities such as `bg-nt-paper`, `text-nt-ink-subtle`, and `border-nt-rule-strong`.
- Radii use `--radius-nt-*`, which generates `rounded-nt-control`.
- Shadows use `--shadow-nt-*`, which generates `shadow-nt-popover`.

Only the 14 dynamic Tenant tokens (`--nt-tenant-brand*`, `--nt-tenant-focus-ring`, `--nt-brand*`, and `--nt-focus-ring`) and the 5 raw-referenced static tokens (`--nt-surface`, `--nt-rule`, `--nt-ink`, `--nt-ink-muted`, and `--nt-platform-accent`) stay in `:root` as `--nt-*` custom properties and are bridged through `@theme inline` via `var(--nt-*)`. Keep literal hex values out of `@theme inline` so per-tenant overrides of `--nt-tenant-brand` inherit into every generated utility at runtime.

## Operational mode

Used by `/login`, `/register`, `/tenantSlug/counter/...`, and `/tenantSlug/tenant/...`.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-paper` | `#f3f5f4` | Main workspace background |
| `--nt-surface` | `#ffffff` | Primary pane, form, and table surface |
| `--nt-well` | `#e8ecea` | Recessed summary strip, table header, inactive toggle track |
| `--nt-rule` | `#d4dcd8` | Structural pane and table dividers |
| `--nt-rule-strong` | `#748880` | Input borders and hover pane borders |
| `--nt-ink` | `#13221d` | Primary text, headings, and tabular key performance indicators |
| `--nt-ink-muted` | `#465952` | Supporting descriptions and table metadata |
| `--nt-ink-subtle` | `#5b6d66` | Helper text, disabled captions, placeholders |
| `--nt-rail-tenant` | `#0f2925` | Tenant portal navigation rail |
| `--nt-brand` | `#0e5a4f` | Primary buttons, active navigation pills, focus indicators |
| `--nt-brand-strong` | `#094038` | Primary hover and pressed state |
| `--nt-brand-wash` | `#e3f1ee` | Selected row tint and active service chip background |
| `--nt-brand-border` | `#86b8b0` | Serving group border and status stripe; remapped to `--nt-tenant-brand-border` inside `[data-tenant-theme='customer']` |
| `--nt-brand-ink` | `#0e5a4f` | Contrast-safe brand ink for text and icons on light surfaces; remapped to `--nt-tenant-brand-ink` inside `[data-tenant-theme='customer']` |
| `--nt-on-brand` | `#ffffff` | Fixed foreground on platform accent, moss, amber, and crimson fills; never inherits the tenant contrast |
| `--nt-brand-foreground` | `#ffffff` | Dynamic foreground on `--nt-brand` fills; remapped to `--nt-tenant-brand-contrast` inside `[data-tenant-theme='customer']` |

## Customer mode

Used by `/tenantSlug/...` and embedded `/tenantSlug/widget` flows. The tenant brand pair is the only token a tenant configuration may override.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-customer-canvas` | `#f6f8f7` | Mobile-first page backdrop |
| `--nt-customer-card` | `#ffffff` | Booking sheet and perforated queue ticket body |
| `--nt-tenant-brand` | `#0e5a4f` | White-label brand override injected per tenant configuration |
| `--nt-tenant-brand-strong` | `color-mix(in srgb, var(--nt-tenant-brand) 82%, black)` | Derived darker tenant brand hover/pressed state |
| `--nt-tenant-brand-wash` | `color-mix(in srgb, var(--nt-tenant-brand) 10%, white)` | Derived tinted tenant selection wash |
| `--nt-tenant-brand-border` | `#0e5a4f` | WCAG 2.2 AA (>= 3.0:1 on `#ffffff`, `#f6f8f7`, `#e8ecea`, and the 10% brand wash) tenant border color for light customer surfaces |
| `--nt-tenant-brand-contrast` | `#ffffff` | Foreground label color paired with the tenant brand |
| `--nt-tenant-brand-ink` | `#0e5a4f` | WCAG 2.2 AA (>= 4.5:1 on `#ffffff`, `#f6f8f7`, `#e8ecea`, and the 10% brand wash) tenant ink color for text and icons on light customer surfaces |
| `--nt-tenant-focus-ring` | `#0e5a4f` | WCAG 2.2 AA (>= 3.0:1 on `#ffffff`, `#f6f8f7`, `#e8ecea`, and the 10% brand wash) tenant focus outline color for customer interactive controls |
| `--nt-ticket-perforation` | `#cbd5d0` | Dashed tear line and semicircular side notches on digital tickets |

The `[tenantSlug]` layout reads the server-only `TENANT_BRANDING` map and injects `--nt-tenant-brand`, `--nt-tenant-brand-contrast`, `--nt-tenant-brand-ink`, `--nt-tenant-brand-border`, and `--nt-tenant-focus-ring` as inline custom properties on its wrapper element. Customer layout boundaries (`CustomerWebShell`, standalone `CustomerMainSurface`, `CheckInLandingShell`, `WidgetShell`, and customer/widget `RouteRecoveryView`) apply `data-tenant-theme="customer"`, which remaps `--nt-brand`, `--nt-brand-strong`, `--nt-brand-wash`, `--nt-brand-border`, `--nt-brand-ink`, `--nt-brand-foreground`, and `--nt-focus-ring` to the tenant palette so shared UI primitives inherit tenant branding automatically while keeping `--nt-on-brand` fixed at `#ffffff`. `brand` and `contrast` are validated as one `#RRGGBB` pair meeting at least 4.5:1 contrast (WCAG 2.2 SC 1.4.3): if either is missing, malformed, or fails contrast, both fall back to `#0E5A4F` on `#FFFFFF`, and a valid `logo` URL survives independently. Unknown slugs and malformed JSON also use the default pair without failing the request. No `<style>` tag or `:root` mutation is involved, so Operational, Lobby TV, and Platform Governance palettes never change per Tenant. `--nt-tenant-brand-contrast` and `--nt-brand-foreground` stay reserved for dynamic brand fills; fixed Operational, Platform, and semantic fills use `--nt-on-brand`, and light-surface tenant text and icons use `--nt-brand-ink` / `--nt-tenant-brand-ink`.

## Lobby TV mode

Used by `/tenantSlug/display` for 16:9 waiting-room screens.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-lobby-bg` | `#0c1816` | Full-viewport departure board background |
| `--nt-lobby-panel` | `#122320` | Equal-sized ticket card surface in both columns |
| `--nt-lobby-divider` | `#182c28` | Horizontal row rules and column splitters |
| `--nt-lobby-ink` | `#f1f6f4` | Primary ticket codes and service labels |
| `--nt-lobby-muted` | `#9ab0a9` | Service names and secondary clock text |
| `--nt-lobby-call-beacon` | `#f59e0b` | Active call destination badge and flash border |
| `--nt-lobby-serve-dot` | `#34d399` | Active serving destination badge and status indicator |

## Platform governance mode

Used by `/admin/login` and `/admin/...` so platform operations cannot be mistaken for a single facility.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-platform-canvas` | `#f1f2f4` | Cool neutral governance data background |
| `--nt-platform-surface` | `#ffffff` | Tenant registry tables, quota drawers, overview panes |
| `--nt-platform-rail` | `#181c22` | Persistent left navigation rail |
| `--nt-platform-banner` | `#1f242d` | Top platform identity bar displaying global scope |
| `--nt-platform-accent` | `#1d4e78` | Primary governance action and selected navigation indicator |
| `--nt-platform-accent-strong` | `#153a5b` | Hover and pressed state |
| `--nt-platform-accent-wash` | `#e6eff7` | Selected tenant row and filter pill tint |

## Semantic status tokens

Semantic colors never drift per tenant. `SemanticStatusBadge` pairs each state with a lucide icon and the canonical Vietnamese label below.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-amber-ink` | `#92400e` | Attention foreground for calling, holding, pending approval, and warning |
| `--nt-amber-wash` | `#fef3c7` | Attention background wash |
| `--nt-amber-border` | `#f59e0b` | Attention border, beacon, and calling shadow ring |
| `--nt-moss-ink` | `#2d6a4f` | Completed foreground |
| `--nt-moss-wash` | `#edf6f1` | Completed background wash |
| `--nt-moss-border` | `#c7e0d3` | Completed border |
| `--nt-crimson-ink` | `#b42318` | Negative foreground for no-show, cancellation, suspension, rejection, critical, and failure |
| `--nt-crimson-wash` | `#fee4e2` | Negative background wash |
| `--nt-crimson-border` | `#fca5a5` | Negative border |
| `--nt-status-positive-ink` | `#0e5a4f` | Fixed operational foreground for serving, active, available, and success status badges/banners |
| `--nt-status-positive-wash` | `#e3f1ee` | Fixed operational background wash for serving, active, available, and success status badges/banners |
| `--nt-status-positive-border` | `#86b8b0` | Fixed operational border for serving, active, available, and success status badges/banners |
| `--nt-status-appointment-bg` | `#0e5a4f` | Fixed operational fill for `APPOINTMENT` status badges |
| `--nt-status-appointment-ink` | `#ffffff` | Fixed operational foreground for `APPOINTMENT` status badges |

## Focus ring tokens

High-contrast solid `:focus-visible` outline colors (WCAG 2.2 SC 1.4.11 and SC 2.4.7) used with `outline-2 outline-offset-2` across buttons, inputs, selects, textareas, and dark-rail navigation links.

| Token | Value | Role |
| --- | --- | --- |
| `--nt-focus-ring` | `#0e5a4f` | Default focus outline on light operational and customer surfaces |
| `--nt-focus-ring-inverse` | `#f3f5f4` | Focus outline on dark tenant and platform rails |
| `--nt-focus-ring-platform` | `#1d4e78` | Focus outline on platform governance actions |
| `--nt-focus-ring-danger` | `#b42318` | Focus outline on destructive actions and invalid form controls |

| Status | Vietnamese label | Tone tokens | Paired icon |
| --- | --- | --- | --- |
| `WAITING` | Đang chờ | `border-nt-rule bg-nt-well text-nt-ink-muted` | Clock |
| `CALLING` | Đang gọi | `border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink` | BellRing |
| `HOLDING` | Đang giữ chỗ | `border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink` | Pause |
| `PENDING_APPROVAL` | Chờ phê duyệt | `border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink` | Hourglass |
| `WARNING` | Cảnh báo | `border-nt-amber-border bg-nt-amber-wash text-nt-amber-ink` | TriangleAlert |
| `SERVING` | Đang phục vụ | `border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink` | Play |
| `ACTIVE` | Hoạt động | `border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink` | Activity |
| `AVAILABLE` | Còn trống | `border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink` | CircleCheck |
| `SUCCESS` | Thành công | `border-nt-status-positive-border bg-nt-status-positive-wash text-nt-status-positive-ink` | Check |
| `COMPLETED` | Hoàn thành | `border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink` | CheckCheck |
| `NO_SHOW` | Vắng mặt | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | UserX |
| `CANCELLED` | Đã hủy | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | CircleX |
| `SUSPENDED` | Tạm ngưng | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | Ban |
| `REJECTED` | Từ chối | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | CircleSlash |
| `CRITICAL` | Vượt ngưỡng | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | OctagonAlert |
| `FAILED` | Thất bại | `border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink` | OctagonX |
| `APPOINTMENT` | Đặt hẹn | `border-nt-status-appointment-bg bg-nt-status-appointment-bg text-nt-status-appointment-ink` | CalendarCheck |
| `WALK_IN` | Vãng lai | `border-nt-rule-strong bg-nt-surface text-nt-ink-muted` | Footprints |

## Radii and floating shadows

| Token | Value | Role |
| --- | --- | --- |
| `--nt-radius-instrument` | `4px` | `<kbd>` badges, inline machine-code chips, compact table cells |
| `--nt-radius-control` | `6px` | Inputs, buttons, status pills, queue row cards |
| `--nt-radius-pane` | `10px` | Workspace panels, dialogs, drawers, alert banners |
| `--nt-radius-ticket` | `14px` | Digital queue ticket and mobile booking container |
| `--nt-shadow-calling` | `0 4px 14px rgba(19, 34, 29, 0.08), 0 0 0 1px #f59e0b` | Urgent calling banner and card |
| `--nt-shadow-popover` | `0 8px 20px -4px rgba(19, 34, 29, 0.1), 0 0 0 1px #d4dcd8` | Floating popovers and menus |
| `--nt-shadow-modal` | `0 24px 48px -12px rgba(19, 34, 29, 0.18), 0 0 0 1px #d4dcd8` | Modal dialogs and side drawers |
| `--nt-shadow-skip-link-focus` | `0 0 0 6px var(--nt-surface), var(--shadow-nt-modal)` | Opaque light halo and modal elevation for two-color `SkipLink` focus indicator |

Operational panes stay flat: `1px solid` rules and no drop shadow. Shadows are reserved for active interaction layers.

## Typography

`Be Vietnam Pro` and `JetBrains Mono` are self-hosted at build time through `next/font/google` in `src/app/fonts.ts` and exposed as `--font-sans` and `--font-mono` CSS variables in `src/app/layout.tsx` (and `src/app/global-error.tsx`).

- Global body line height is `1.55` so stacked Vietnamese tone marks never clip.
- Apply `font-tabular` to metrics, prices, countdowns, and ticket numbers.
- Reserve `JetBrains Mono` for machine identifiers, countdown timers, and `<kbd>` shortcut hints.