# NextTurn

A multi-tenant queue management and appointment booking platform uniting advance reservations and walk-in reception for service businesses.

## Language

### Platform & Tenancy

**Platform**:
A deployed NextTurn instance owned and operated by the Platform Owner (Vietnamese UI: *Nền tảng*).
_Avoid_: System, App

**Platform Owner**:
The organization that owns and commissions the Platform.
_Avoid_: Customer (as acquirer), Sponsor, Client

**Platform Administrator**:
Platform Owner personnel responsible for approving, configuring, and monitoring Tenants across the Platform (Vietnamese UI: *Quản trị viên nền tảng*).
_Avoid_: SuperAdmin, System Admin

**Business**:
A service organization using the Platform to manage customer appointments and walk-in queues.
_Avoid_: Company, Merchant, Store

**Tenant**:
An isolated operational workspace representing a single Business on the Platform, currently mapped one-to-one with a Business (Vietnamese UI: *Cơ sở*; Tenant identifier label: *Mã cơ sở*).
_Avoid_: Organization, Workspace, Account

**Tenant Registration**:
A public application submitted by a Business to join the Platform, creating a Tenant that a Platform Administrator must approve before it becomes active.
_Avoid_: Signup, tenant signup

**Quota**:
A Platform-imposed ceiling on one dimension of a Tenant's operational scale, such as active staff or daily tickets, beyond which the Tenant must request elevation (Vietnamese UI: *Hạn ngạch*).
_Avoid_: Limit, Cap, Allowance

**Standard Quota**:
The capacity preset a Tenant receives when it joins the Platform, covering staff, daily tickets, services, and future appointments (Vietnamese UI: *Hạn ngạch chuẩn*).
_Avoid_: Default limit, enterprise plan

### Access & Integration

**Widget**:
The embeddable booking interface a Business integrates into its own website so End-users can book Services there.
_Avoid_: Plugin, embed

**Widget Key**:
The public identifier a Widget presents to the Platform, paired with a non-client-exposed Widget Secret Key.
_Avoid_: Public key, API key

**Allowed Origin**:
A full `scheme://host[:port]` origin registered by a Business to authorize embedding its Widget on an external website.
_Avoid_: Bare domain, Whitelist hostname

**Identity Provider**:
An external authentication provider (Google, Microsoft Entra, OIDC, or SAML) linked to a Tenant so its personnel can sign in with corporate credentials.
_Avoid_: SSO provider

### Locations and Service Points

**Reception Point**:
A physical front-desk location where Customers check in, hosting a static or 60-second rotating QR code and recorded on the Queue Ticket the check-in issues (Vietnamese UI: *Điểm tiếp đón*).
_Avoid_: Check-in desk, Kiosk, Station

**Service Point**:
The resource that serves a Queue Ticket, either a person (`Bác sĩ Lan`) or a room (`Phòng C302`); roster-only, without Platform login, and limited to one Customer at a time (Vietnamese UI: *Điểm phục vụ*).
_Avoid_: Specialist, Provider, Doctor, Service Staff

**Call Label**:
The free-text destination announced when a Queue Ticket is called, such as `Quầy 02` or `Phòng 201`; a label rather than a configured station (Vietnamese UI: *Quầy phục vụ*).
_Avoid_: Service Point, Station, Destination

### Tenant Personnel

**Tenant Administrator**:
Business personnel with full administrative authority over a Tenant's services, staff, shift schedules, and settings (Vietnamese UI: *Quản trị viên cơ sở*).
_Avoid_: Business Owner, Org Admin

**Tenant Staff**:
All Business personnel recorded within a Tenant, encompassing the Tenant Administrator, Counter Staff, and the roster records that represent Service Points (Vietnamese UI: *Nhân sự*).
_Avoid_: Employee, Worker

**Counter Staff**:
Tenant Staff who check in Booking Customers, issue or advance Queue Tickets, and serve End-users at a Reception Point (Vietnamese UI: *Nhân viên quầy*).
_Avoid_: Receptionist, Desk Agent

### End-users & Customers

**Customer**:
A person visiting or reserving Services at a Business, encompassing both Walk-in Customers and Booking Customers.
_Avoid_: Client, Patron, Guest

**End-user**:
Collective term for Walk-in Customers and Booking Customers interacting with a Tenant's customer-facing booking and queue experiences.
_Avoid_: Consumer, Visitor

**Walk-in Customer**:
A Customer who joins a live Service Queue on-site without a prior Appointment.
_Avoid_: Walk-in, Unscheduled Visitor

**Booking Customer**:
A Customer who reserves a Service Time Slot in advance via an Appointment.
_Avoid_: Booking User, Appointee

**Customer Feedback**:
A post-service rating a Customer submits against a completed Queue Ticket through a single-use link (Vietnamese UI: *Đánh giá trải nghiệm*).
_Avoid_: Review, Rating, Survey

### Services, Scheduling & Queuing

**Service**:
A defined offering provided by a Business with a standard duration and price, acting as the pooled unit of Time Slot capacity and live queuing.
_Avoid_: Offering, Procedure

**Shift Schedule**:
A Tenant's configurable work-assignment matrix pivoting across staff, Services, dates, and hours to allocate staffing capacity.
_Avoid_: Roster, Timetable

**Time Slot**:
A discrete bookable time window matching a Service's standard duration, whose capacity reflects active staff scheduled to cover it.
_Avoid_: Slot, Window

**Slot Holding**:
A temporary exclusive reservation of a Time Slot during End-user checkout, released automatically on expiry or manually before an Appointment is confirmed.
_Avoid_: Hold, reservation

**Appointment**:
A confirmed advance reservation for a specific Service and Time Slot held by a Booking Customer prior to queue check-in.
_Avoid_: Booking, Reservation

**Delegated Booking**:
An Appointment booked on behalf of another recipient whose email verification establishes ownership of the resulting Appointment (Vietnamese UI: *Đặt cho người khác*).
_Avoid_: Proxy booking, Guest booking

**Consensual Service Point Reassignment**:
Switching a Booking Customer's appointed Service Point to another eligible Service Point or to pooled auto-routing only after explicit Customer consent, recording an optional operational reason.
_Avoid_: Silent fallback, Auto-override, Specialist swap

**Immediate Intake**:
Atomically admitting an arriving Booking Customer directly into `SERVING` at an idle eligible Service Point without passing through `WAITING` and `call-next`.
_Avoid_: Fast-track, Walk-in bypass

**Queue**:
An ordered waiting stream scoped per Service that ingests both Walk-in Customers and checked-in Booking Customers.
_Avoid_: Line, Waitlist

**Queue Ticket**:
A numbered turn issued to an End-user in a Service Queue, occupying the waiting, calling, serving, completed, or no-show states and moved between them by calling, recalling, serving, completing, or marking the Customer as a no-show.
_Avoid_: Token, Number, Slip

**Lobby Display**:
A public, unauthenticated screen in a Business's waiting area showing called and served Queue Tickets by code, Service, and Call Label only (Vietnamese UI: *Màn hình sảnh*).
_Avoid_: TV, Monitor, Screen

### Notifications and Alerts

**Notification Template**:
A Tenant-owned, editable message carrying placeholders, rendered into the text of an outbound notification for a queue event (Vietnamese UI: *Mẫu thông báo*).
_Avoid_: Message, Snippet, Email template

**Overtime Alert**:
A dashboard signal that a Service Point has served several consecutive Queue Tickets beyond the Service's standard duration (Vietnamese UI: *Cảnh báo vượt định mức*).
_Avoid_: Delay warning, SLA breach

**Turn Alert**:
A Customer-activated browser notification on the active Queue Ticket page when their turn is approaching or called (Vietnamese UI: *Thông báo đến lượt*).
_Avoid_: Push notification, SMS alert, Turn reminder
