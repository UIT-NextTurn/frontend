---
status: superseded by ADR-0004
---

# Use Pooled Service Capacity Without Practitioner Selection

Superseded by [ADR-0004](./0004-appointed-service-point-dispatch.md). This file preserves the original decision and its rationale.

We will model every Service as a single pooled queue and a single pool of Time Slot capacity, with no practitioner selection anywhere in the frontend: End-users book a Service and a slot, never a named person, and Counter Staff call the next ticket in the Service queue rather than choosing a practitioner.

## Context

The backend separates two staff roles that serve Customers. `COUNTER` staff operate the queue and hold Platform logins. `SPECIALIST` staff exist only as rostered scheduling capacity: `SPECIALIST` staff skip Keycloak provisioning entirely, carry a null `keycloakUserId`, and cannot sign in.

Capacity is attached to the Service, not to a person. `tenant__time_slots` carries `capacity_per_slot` scoped by `service_id`, with no `staff_id` column, and the appointment request names only a `slotId`. A Queue Ticket does carry a `provider_id`, but the backend assigns it: `call-next` selects a rostered specialist for the Service, preferring the one with the fewest handled tickets today, and rejects the call with `NO_AVAILABLE_SPECIALIST` when no specialist is on shift.

Offering practitioner choice therefore requires backend changes (specialist accounts, per-practitioner slot capacity, practitioner-scoped dispatch) that this frontend effort is not permitted to make.

## Considered Options

- **Pooled service capacity, no practitioner selection (Chosen):** One queue and one capacity pool per Service. `providerId` and `providerName` are displayed as dispatch outcomes, never as user choices. The Counter Workstation blocks `call-next` with a recovery step when the backend reports `NO_AVAILABLE_SPECIALIST`.
- **Per-practitioner booking and dispatch:** Customers pick a named practitioner and Counter Staff dispatch to one directly. This needs specialist login credentials, slot capacity partitioned per practitioner, and new dispatch endpoints, so it cannot ship against the current backend.

## Consequences

- Booking, wait estimation, and queue position all describe the Service pool, so a Customer sees the same wait estimate regardless of who eventually serves them. Lobby Display omits provider names entirely.
- Counter Staff cannot route a ticket to a specific colleague through the UI, because the backend chooses. Workload balancing is a backend concern surfaced read-only through specialist workload data.
- A Tenant that rosters only `COUNTER` staff cannot issue queue tickets at all: `call-next` fails until at least one `SPECIALIST` is on an active shift. This is a backend constraint the frontend surfaces as an actionable error, not a defect to work around with a fake specialist record.
- Reversing this decision later means new backend capability, not a frontend refactor, which is why it is recorded here rather than left implicit in the screens.