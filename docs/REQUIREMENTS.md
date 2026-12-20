# OpsTrack requirements

## Problem and users

A small operations team needs a shared record of disruptions to cloud services. Scattered messages make it hard to tell who owns an incident, whether it has been resolved, and what happened before it was reopened. OpsTrack gives team members a searchable incident record and gives admins a way to maintain the service catalog and remove erroneous reports from normal views.

## MVP features and acceptance criteria

| ID | Feature | Acceptance criterion |
| --- | --- | --- |
| R01 | Sign-in and account provisioning | A locally provisioned member and admin can sign in and out. A session survives an API restart, expires after eight hours, and becomes unusable after logout. Direct API requests enforce the same permissions as the UI. |
| R02 | Service catalog | Any signed-in user can see service names. An admin can create or rename a service, and existing incidents continue to reference it and display its current name. A member cannot change the catalog. |
| R03 | Report and triage | A member can report an incident against an existing service and set severity and the affected environment (production, staging, or development). The incident starts Open, gets a server timestamp and first timeline event, and is visible after reload. An unassigned incident can be claimed by its current user. An owner can release it, and an admin can release any assignment. |
| R04 | Incident lifecycle | Users can edit incident details, investigate, resolve with nonblank notes, reopen into Investigating, and close from Resolved. Every illegal transition is rejected. Reopening clears the current resolution while retaining the previous resolution. Closed incidents reject workflow edits and transitions. |
| R05 | Concurrent updates and removal | Competing writes using the same incident version commit at most once. Every committed incident change produces exactly one timeline event in the same write. An admin can remove an erroneous incident from normal views, and it disappears from detail, listings, and dashboard counts. |
| R06 | Browsing and dashboard | Users can filter by service, severity, status, and environment, search by title prefix, and paginate in a stable order. The dashboard displays open workload, severity counts, and resolutions across seven UTC calendar days. |
| R07 | Demonstration | A clean local setup can provision accounts and load clearly synthetic services and incidents. A candidate can demonstrate the incident lifecycle and the member/admin boundary without cloud credentials. |

The retained timeline contains the latest 100 incident changes. The app shows that history is truncated once it reaches that limit and an older event is discarded. It also keeps the most recent prior resolution after reopening, including when its event falls outside the timeline. [Lifecycle diagram](../README.md#incident-lifecycle) · [Retention rules](DATA_MODEL.md#atomic-writes-and-retention)

## User workflows

1. **Report and triage.** Sign in, choose an existing service, severity, and environment, enter a title and description, and submit. Open the incident and claim it. Move it to Investigating if investigation is needed.
2. **Resolve and review.** Resolve from Open or Investigating with notes. Review the timestamp and event in the detail view. Reopen a recurrence into Investigating, or close a resolved incident. Closed incidents remain visible in normal views until an admin removes them.
3. **Manage services and correct records.** Sign in as an admin, add or rename a service, and confirm existing incident references still work. Soft-delete an erroneous incident and verify that normal views ignore it.
4. **Find work and review trends.** Filter and search the incident list, then review active severity counts and the seven-day resolution summary.

## Nonfunctional requirements

- Use same-origin browser requests, a MongoDB-backed session, server-side authorization, and CSRF checks for browser mutations.
- Validate input at the API boundary. Show useful empty, loading, validation, conflict, and outage states without exposing internal errors or credentials.
- Use semantic form labels and keyboard-operable controls. Make severity and status understandable from text as well as color.
- Run locally against the existing standalone MongoDB installation. Keep application test data separate from development data.
- Keep the incident workflow and permission checks available when the dashboard chart cannot load. Provide exact daily counts in a table alongside the Recharts visualization.

## Scope exclusions

Actual monitoring or alert ingestion, notifications, attachments, SSO, password recovery, self-service registration, in-app user administration, multi-tenancy, on-call scheduling, incident restoration and archival audit exports are outside the MVP. The local standalone setup has no high availability. See the [architecture](ARCHITECTURE.md) and [test plan](TEST_PLAN.md) for the implementation and release gates.
