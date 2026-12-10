---
status: accepted
---

# Honor Appointed Service Points and Explicit Dispatch

Service capacity remains pooled by default, but a Booking Customer's appointed Service Point and a Counter Staff member's explicit Service Point selection are authoritative. The backend owns dispatch eligibility and capacity reservation; the frontend reflects those decisions and never silently substitutes another Service Point.

## Context

ADR-0003 prohibited practitioner selection because it treated capacity as an undifferentiated Service pool. The backend contract also carries `requestedProviderId` on Appointments and `providerId` on Queue Tickets, and `serve` accepts an explicit `providerId`. Its current fallback can replace an unavailable appointed Service Point, which breaks the booking promise. Its fixed auto-completion scheduler also imposes one completion policy on every Tenant.

A Service Point is the roster-only serving resource, whether a person or a room. The free-text `counterLabel` is a separate Call Label used for announcements and Lobby Display cards.

## Decision

- Walk-in dispatch defaults to `Tự động cân bằng`. Counter Staff may explicitly select a Service Point; that selection remains authoritative through errors and resets to auto only after a successful `serve`.
- An appointed Queue Ticket locks to its appointed Service Point. The frontend sends that `providerId` on `serve`, prevents override, and reports an availability error when the clerk tries to admit a locked ticket. No fallback occurs.
- `call-next` skips an ineligible appointed ticket and selects the next eligible ticket in priority order. The skip alone does not produce an error banner. The console visually disables a locked ticket when the backend supplies its lock state.
- The backend owns cross-Service capacity reservation, atomic eligibility checks, and lock-state reporting. The frontend refreshes the board, appointments, and linked tickets together every 10 seconds and does not duplicate the load-balancing algorithm.
- `standardDuration` is an operational planning value, not a hard service-time ceiling. Rare overruns are acceptable when a Tenant sets that value from a high percentile of historical service time; the on-site manager handles the resulting flow, and an appointed ticket may wait without reassignment.
- Auto-completion is Tenant-configurable. While enabled, the existing 150% threshold and 60-second scheduler apply. While disabled, the console keeps the elapsed timer and overtime warning but shows no imminent-auto-completion state.

## Considered Options

- **Strict pooled capacity without selection:** Rejected because it cannot honor an appointed Service Point and contradicts the existing provider fields.
- **Frontend-owned load balancing:** Rejected because it duplicates backend business rules and races with other clerks.
- **Automatic fallback for appointed tickets:** Rejected because it breaks the booking promise.

## Consequences

- ADR-0003 is superseded. Service pooling remains the default for unappointed Walk-in dispatch, not a prohibition on explicit or appointed Service Points.
- Correct enforcement requires backend changes for skip behavior, cross-Service reservation, lock-state reporting, recovery, and Tenant-controlled auto-completion. The frontend cannot provide those guarantees alone.
- Reservation reduces avoidable collisions but does not guarantee an on-time appointment start when earlier service overruns.
- Lobby Display and customer-facing Queue Tickets continue to show the Call Label without practitioner names.
