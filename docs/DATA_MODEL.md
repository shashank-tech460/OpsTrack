# OpsTrack data model

Store ObjectIds as ObjectIds and times as BSON dates. Serialize IDs as lowercase 24-character hexadecimal strings and timestamps as UTC ISO 8601 strings. Text length limits use the shared contracts' Unicode code-point counts after trimming or the specified normalization. The development database is `opstrack_dev`. See [test isolation](TEST_PLAN.md) for other database names.

## Collections and indexes

~~~mermaid
erDiagram
    USERS ||..o{ SESSIONS : authenticates
    USERS ||..o{ SERVICES : creates
    USERS ||..o{ INCIDENTS : reports
    USERS |o..o{ INCIDENTS : owns
    SERVICES ||..o{ INCIDENTS : classifies
    USERS {
        ObjectId _id PK
        string email
        string role
        boolean active
    }
    SESSIONS {
        ObjectId _id PK
        ObjectId userId
        string tokenDigest
        Date expiresAt
    }
    SERVICES {
        ObjectId _id PK
        ObjectId createdBy
        string name
        string nameKey
    }
    INCIDENTS {
        ObjectId _id PK
        ObjectId serviceId
        ObjectId createdBy
        ObjectId assigneeId "Nullable"
        int version
        Date deletedAt "Nullable"
        object resolution "Embedded"
        object previousResolution "Embedded"
        array timeline "Embedded events, latest 100"
    }
~~~

The diagram shows four MongoDB collections and selected fields. Dashed relationships indicate ObjectId references maintained by the application. The `owns` relationship is the optional assignment. Timeline events live inside the incident document, and event actors, resolution authors, and the operator who soft-removes a record reference users.

| Collection | Fields and constraints | Indexes |
| --- | --- | --- |
| `users` | `_id`, `email` (trimmed, lowercased, valid email, at most 254 characters), `displayName` (trimmed, 1–80), `passwordHash` (encoded algorithm, parameters, salt and digest), `role` (`member` or `admin`), `active` (boolean, default true), `createdAt` (server date). Keep users and display names stable for historical references. | Unique `email` |
| `services` | `_id`, `name` (trimmed, 1–80), `nameKey` (NFKC-normalized lowercase name), `createdBy` (user ID), `createdAt`, `updatedAt`. Require a nonblank normalized name. | Unique `nameKey` |
| `sessions` | `_id`, `tokenDigest` (SHA-256 hex), `userId` (user ID), `csrfToken` (separate random 32-byte value encoded as base64url), `createdAt`, `expiresAt` (eight hours after creation). Authentication requires a matching row, an unexpired timestamp, and an active user. | Unique `tokenDigest`, `userId` for revocation, TTL `expiresAt` with `expireAfterSeconds: 0` |
| `incidents` | See fields below. | See incident indexes below. |

Apply unique indexes before handling requests and map service name collisions to `409 SERVICE_NAME_EXISTS`. MongoDB TTL cleanup can lag, so queries always require `expiresAt > now`. References are application-validated. Users and services remain addressable for history, and the MVP provides no service or user deletion endpoint. [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/)

### Incident fields

| Field | Type and constraint |
| --- | --- |
| `_id`, `serviceId`, `createdBy` | ObjectIds. Service must exist. Creator comes from the authenticated session. |
| `assigneeId` | Nullable user ObjectId, initially null. Claim sets the caller's ID. Release clears it. |
| `title`, `titleKey` | Trimmed title, 3–120 characters. `titleKey` is NFKC-normalized and lowercase for prefix search. Generate it on create and title edit. |
| `description` | Trimmed string, 1–4,000 characters |
| `severity` | `SEV1`, `SEV2`, `SEV3`, or `SEV4` |
| `environment` | Required incident classification. One of `production`, `staging`, or `development`. |
| `status` | `open`, `investigating`, `resolved`, or `closed` |
| `resolution` | Null or `{ notes, resolvedAt, resolvedBy }`. Notes are trimmed and 1–2,000 characters. The server sets the date and actor. Current resolution is present in Resolved and Closed. |
| `previousResolution` | Null or the latest resolution copied during a reopen. Retained independently of timeline trimming until another reopen replaces it. |
| `createdAt`, `updatedAt`, `closedAt` | Server dates. `closedAt` starts null and is set once on close. |
| `deletedAt`, `deletedBy` | Nullable server date and admin ID, both initially null. Written together on soft deletion. |
| `version` | Positive integer, initially 1. Increment once per committed mutation. Use this field for concurrency and disable the ODM's separate incident version key. |
| `timeline` | Array of the last 100 events in ascending version order. Embedded events omit ODM-generated IDs. |

Create incident indexes on `{deletedAt:1,updatedAt:-1,_id:-1}`, `{deletedAt:1,createdAt:-1,_id:-1}`, `{deletedAt:1,status:1,updatedAt:-1,_id:-1}`, `{deletedAt:1,serviceId:1,updatedAt:-1,_id:-1}`, `{deletedAt:1,titleKey:1}` with simple collation, and `{deletedAt:1,"resolution.resolvedAt":1}`. Additional filters can run against the bounded MVP dataset. Use `{deletedAt:null}` as the shared predicate for incident lists, details, mutation lookups, and dashboard inputs.

Service names can change. Incidents store the service ID only and the client resolves the current display name from the service catalog. A rename neither rewrites incident history nor changes incident versions. Project user references to `{id, displayName}` and batch user lookups for DTOs.

## Transition matrix

| Current | To Open | To Investigating | To Resolved | To Closed |
| --- | --- | --- | --- | --- |
| Open | — | Allow | Require notes | — |
| Investigating | — | — | Require notes | — |
| Resolved | — | Reopen | — | Allow |
| Closed | — | — | — | — |

Create always starts Open. Resolving sets the current resolution using a single server timestamp. Reopening copies the current resolution into `previousResolution` and the event payload, then clears `resolution`. Closing sets `closedAt` and keeps the current resolution. Closed is terminal for workflow, edits, and assignment. Admin soft deletion only changes deletion metadata, version, update time, and audit history. [Lifecycle diagram](../README.md#incident-lifecycle)

## Atomic writes and retention

1. Read the visible incident and compare its version to the required `If-Match` tag. Validate the proposed operation against that version, including state, authorization, and service existence when changed.
2. Use one conditional `findOneAndUpdate` filtered by `_id`, `deletedAt:null`, and expected `version`. Apply the new fields and `updatedAt`, increment `version`, and append one event with `$push`, `$each`, and `$slice:-100`. Return the post-update document. Use no upsert. Creation inserts the whole initial document with event 1.
3. If a concurrent change defeats the conditional write, check visibility again. Return `404` if missing or soft-deleted and `412` if a visible version changed. A rejected operation appends no event. All database errors use the API error mapping. [MongoDB conditional atomic writes](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

Each event is `{ version, at, actorId, type, detail }`. Actor and time are captured from the authenticated request and server clock. The API projects `actorId` into an actor reference.

| Type | Detail |
| --- | --- |
| `created` | Empty object |
| `edited` | `{ fields }` listing the changed public field names, without old field bodies |
| `assignment_changed` | `{ fromAssigneeId, toAssigneeId }`, either ID nullable |
| `status_changed` | `{ from, to }` plus `resolution` on resolve and `previousResolution` on reopen |
| `soft_deleted` | Empty object |

The newest 100 changes include creation while it is in range. Older events are discarded on that same write. `timelineTruncated` is true once the incident version exceeds 100. The latest prior resolution remains available separately. Earlier resolution cycles are available while their events are retained. Soft-deleted records remain stored with no purge or restore endpoint.

## Dashboard metric rules

Capture one UTC `asOf` at request start. The seven-day window starts at UTC midnight six calendar dates before the `asOf` date and ends at UTC midnight after the `asOf` date, using a half-open interval. Emit seven buckets in date order, including zero counts.

- **Active incidents** are non-deleted Open and Investigating incidents. Count all and by severity, including zero severities.
- **Resolved in window** counts non-deleted Resolved and Closed incidents whose current `resolution.resolvedAt` falls in the interval. The UTC date of this resolution sets the trend bucket. The report date and closure date have no effect on its bucket. Reopened incidents leave this metric until resolved again.
- **Mean resolution minutes** is the mean of `(current resolution time − created time) / 60000` for the same qualifying incidents, rounded to one decimal. Return null for zero resolutions. This is time since original report, including any reopen cycle.
- MongoDB groups active reports by severity and qualifying resolutions by UTC day. The resolution count, trend, and mean share one aggregation result. The active aggregation and recent incident list are separate reads and can reflect writes that the resolution aggregation has yet to see. Historical counts reflect current incident records, including the effects of reopen and soft deletion.
