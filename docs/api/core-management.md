# Core library management API

## Status and scope

The core management backend provides authenticated read-only
people, visit history, analytics and library settings endpoints.

The canonical request, response and exchange contracts are
exported through `@xie-library/shared`.

This document does not authorize production attendance activation,
frontend integration against an unpublished commit, or additional
mutation endpoints.

## Endpoint inventory

All endpoints below use HTTP GET.

| Endpoint                               | Authorization             |
| -------------------------------------- | ------------------------- |
| `/api/people/search`                   | Faculty, librarian, admin |
| `/api/people/:xieId`                   | Faculty, librarian, admin |
| `/api/visits`                          | Faculty, librarian, admin |
| `/api/people/:xieId/visits`            | Faculty, librarian, admin |
| `/api/analytics/summary`               | Faculty, librarian, admin |
| `/api/analytics/daily`                 | Faculty, librarian, admin |
| `/api/analytics/department`            | Faculty, librarian, admin |
| `/api/analytics/division`              | Faculty, librarian, admin |
| `/api/analytics/hourly`                | Faculty, librarian, admin |
| `/api/analytics/duration`              | Faculty, librarian, admin |
| `/api/analytics/duration-distribution` | Faculty, librarian, admin |
| `/api/analytics/top-visitors`          | Faculty, librarian, admin |
| `/api/admin/settings`                  | Admin                     |
| `/api/kiosk/settings`                  | Authenticated kiosk       |

## Authentication and authorization

Staff endpoints use the existing staff session authentication
and authorization infrastructure.

Faculty authentication requires the configured OTP flow.
Librarian and administrator authentication require OTP and TOTP.

An incomplete authentication challenge does not authorize access
to protected reporting endpoints.

Kiosk endpoints use authenticated device credentials.

Kiosk bearer credentials do not authorize staff endpoints.
Staff session cookies do not authorize kiosk endpoints.

The administrator settings endpoint requires the admin role.

Protected responses include:

- `Cache-Control: no-store`
- `Pragma: no-cache`

Each listed route configures a rate limit of 60 requests per minute.

Clients must preserve the canonical authentication lifecycle and
must not implement independent authentication bypasses.

## People directory

People search uses `PeopleSearchQuerySchema` and
`PeopleSearchExchangeSchema`.

Person profile retrieval uses `PersonParamsSchema` and
`PersonProfileExchangeSchema`.

People search returns `people` and `nextCursor`.

Person profile retrieval returns the current person record.

Invalid request parameters are rejected using the canonical
validation error contract.

A missing person profile produces a not-found error.

## Visit history

Global visit history uses `VisitsQuerySchema` and
`VisitsExchangeSchema`.

Person-specific visit history additionally uses
`PersonParamsSchema` and `PersonVisitsExchangeSchema`.

Visit history returns `visits` and `nextCursor`.

Historical academic classification must be obtained from
the persisted visit snapshot.

Current person names are obtained from the current person record.

A subsequent change to a person's academic classification must
not reclassify historical visits.

## Pagination

People and visit history pagination use signed opaque cursors.

People search cursors are bound to their original search query.

Visit history cursors are bound to their reporting query and
person scope.

Visit history ordering preserves timestamp precision and uses
a stable identifier as the additional ordering component.

Clients must:

- Treat cursors as opaque strings.
- Preserve the original query context when requesting another page.
- Reset pagination when the query context changes.
- Stop pagination when `nextCursor` is null.
- Never construct or modify server-issued cursors.
- Preserve timestamp strings without reducing their precision.

Cursor pagination does not imply a database snapshot spanning
multiple independent HTTP requests.

## Analytics contracts

The common analytics query is validated by `AnalyticsQuerySchema`.

Top visitors use `TopVisitorsQuerySchema`.

Responses are validated using their corresponding shared
exchange schemas:

| Operation             | Exchange schema                      |
| --------------------- | ------------------------------------ |
| Summary               | `AnalyticsSummaryExchangeSchema`     |
| Daily                 | `DailyAnalyticsExchangeSchema`       |
| Department            | `DepartmentAnalyticsExchangeSchema`  |
| Division              | `DivisionAnalyticsExchangeSchema`    |
| Hourly                | `HourlyAnalyticsExchangeSchema`      |
| Duration              | `DurationAnalyticsExchangeSchema`    |
| Duration distribution | `DurationDistributionExchangeSchema` |
| Top visitors          | `TopVisitorsExchangeSchema`          |

Clients must use the public shared contracts rather than
maintaining independently defined reporting response schemas.

## Reporting semantics

Dashboard and export implementations must use identical
reporting semantics.

The canonical reporting timezone is Asia/Kolkata.

Reporting dates and hourly classifications follow IST boundaries.

UTC timestamps must retain their original precision.

Historical department, year and division classifications
come from visit snapshots.

Displayed person names come from the current person record.

Visits without recorded exits must not be treated as completed
visits with zero-minute duration.

Duration aggregates must preserve nullable results when
no eligible completed visits exist.

Duration distribution uses the canonical shared bucket definitions.
Clients must not independently redefine bucket boundaries.

Top visitor reporting combines historical visit counts with
current person names.

The backend is authoritative for reporting calculations.
Dashboard and export clients must not independently recalculate
aggregates using incompatible filters or rounding rules.

## Settings

Administrator settings are validated using
`SettingsResponseSchema`.

Kiosk settings are validated using `KioskSettingsSchema`.

Settings are read from persisted library configuration.

The kiosk settings response is restricted to its canonical
public device-facing contract.

Settings mutation is not exposed by this implementation.

Reading persisted settings does not constitute approval
of the operational attendance policy.

## Error handling

Use the canonical shared error contracts.

Invalid search, person and reporting inputs produce validation
errors.

Authentication and authorization failures must not be treated
as successful empty reporting responses.

Clients must distinguish authentication failures, authorization
failures, invalid requests, rate limiting and server failures.

Do not blindly retry validation or authorization failures.

Endpoint-specific retry policies must be established during
frontend integration and acceptance.

## Integration restrictions

The following remain outside this implementation's acceptance:

- Manual attendance mutation runtime acceptance.
- Settings mutation.
- Device provisioning and credential delivery workflows.
- Authoritative department and division metadata provisioning.
- Operational attendance policy approval under LIM-07.
- Dashboard production integration and end-to-end acceptance.
- Export production integration and end-to-end acceptance.

REV23-F01 remains a tracked future security-hardening item.

REV23-P01 remains closed as an architectural clarification:
historical academic attributes are immutable visit snapshots,
while person names reflect the current person record.

Frontend implementation must use the exact published and
authorized backend integration baseline.

A local working tree or an unpublished candidate is not
an authorized integration baseline.
