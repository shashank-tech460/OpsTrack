# OpsTrack REST API contract

Base path `/api/v1`. Successful JSON responses use `{"data": ...}`. Incident lists add a sibling `meta` object. Errors use `{"error":{"code":"…","message":"…","requestId":"…","fields":{"field":["…"]}}}`. `fields` is optional and limited to validation errors. `204` has no body. All API responses use `Cache-Control: no-store`. IDs are ObjectIds as 24 lowercase hexadecimal characters. Dates are UTC ISO 8601 strings. Character bounds count Unicode code points after the field's specified trimming or normalization. A supplementary character counts once, and an unnormalized base character and combining mark count separately. Explicit byte limits, such as the password limit, count UTF-8 bytes. Request objects reject unknown keys.

## Endpoint inventory

| Method and path | Access | Input | Success |
| --- | --- | --- | --- |
| `GET /health/live` | Public | None | `200` Health |
| `GET /health/ready` | Public | None | `200` Health, `503` when MongoDB is unavailable |
| `POST /auth/login` | Public with login CSRF checks | LoginBody | `200` AuthContext and session cookie |
| `GET /auth/me` | Signed in | None | `200` AuthContext |
| `POST /auth/logout` | Signed in + CSRF | No body | `204`, clear session cookie |
| `GET /services` | Signed in | None | `200` Service array, sorted by normalized name then ID |
| `POST /services` | Admin + CSRF | ServiceNameBody | `201` Service |
| `PATCH /services/:id` | Admin + CSRF | ServiceNameBody | `200` Service |
| `GET /incidents` | Signed in | IncidentListQuery | `200` IncidentSummary array plus PageMeta |
| `POST /incidents` | Signed in + CSRF | IncidentCreateBody | `201` IncidentDetail, `Location`, `ETag` |
| `GET /incidents/:id` | Signed in | None | `200` IncidentDetail and `ETag` |
| `PATCH /incidents/:id` | Signed in + CSRF + `If-Match` | IncidentEditBody | `200` IncidentDetail and new `ETag` |
| `POST /incidents/:id/assignment` | Signed in + CSRF + `If-Match` | AssignmentBody | `200` IncidentDetail and new `ETag` |
| `POST /incidents/:id/transitions` | Signed in + CSRF + `If-Match` | TransitionBody | `200` IncidentDetail and new `ETag` |
| `DELETE /incidents/:id` | Admin + CSRF + `If-Match` | No body | `204` |
| `GET /dashboard` | Signed in | No query parameters | `200` Dashboard |

All body-bearing routes require `application/json` and enforce a 32 KiB limit. Unsafe calls require the exact `Origin`. Login also requires `X-OpsTrack-Intent: login`. Protected unsafe calls carry `X-CSRF-Token` from `/auth/me` or login. See [architecture](ARCHITECTURE.md) for cookie, session, and CSRF lifetime.

Service and incident endpoints return `400 INVALID_JSON` for JSON syntax errors and `422 VALIDATION_FAILED` for valid JSON with the wrong shape. Service names, incident titles, descriptions and resolution notes, and title searches require well-formed Unicode. Malformed percent encoding in a resource ID returns `400 INVALID_ID`. [JSON values and Unicode](https://www.rfc-editor.org/rfc/rfc8259.html#section-8.2)

Login initializes the CSRF token, and `GET /auth/me` returns the current token when a signed-in client reloads. `GET /auth/me` returns `401 AUTH_REQUIRED` for an absent or expired session. Accounts are provisioned with the local operator script.

## Request schemas

| Schema | Fields and checks |
| --- | --- |
| LoginBody | `{email, password}`. Email is trimmed and lowercased, valid, at most 254 characters. Password is 1–128 UTF-8 bytes, with no trimming or normalization. Provisioning requires at least 12 Unicode code points within the same byte limit. |
| ServiceNameBody | `{name}`. Trimmed, 1–80 characters. Normalized name must remain nonblank and unique. |
| IncidentCreateBody | `{serviceId, title, description, severity, environment}`, all required. Existing service ID, trimmed title 3–120, trimmed description 1–4,000, severity `SEV1` through `SEV4`, and environment `production`, `staging`, or `development`. |
| IncidentEditBody | A nonempty partial IncidentCreateBody. An identical resulting record returns `422 NO_CHANGE`. |
| AssignmentBody | `{action}` with `claim` or `release`. Claim assigns an unassigned incident to the requester. Release needs the current assignee or an admin. Claiming an assigned record or releasing an unassigned record returns `409 ASSIGNMENT_CONFLICT`. |
| TransitionBody | `{to:"resolved", notes}` with trimmed notes 1–2,000, or `{to:"investigating"|"closed"}` with no notes field. The backend enforces the [transition matrix](DATA_MODEL.md#transition-matrix). |

All incident updates, assignment operations, and transitions reject Closed with `409 INCIDENT_CLOSED`. Admin removal is allowed for any visible incident. Duplicate service names return `409 SERVICE_NAME_EXISTS`. The last committed service rename determines the current display name, and incident records retain their original service IDs.

### Pagination, filters, and sorting

| Query key | Values |
| --- | --- |
| `page` | Integer 1–1,000, default 1 |
| `limit` | Integer 1–50, default 20 |
| `status` | One of `open`, `investigating`, `resolved`, `closed` |
| `severity` | One of `SEV1`, `SEV2`, `SEV3`, `SEV4` |
| `environment` | One of `production`, `staging`, `development` |
| `serviceId` | One ObjectId string |
| `q` | 2–80 characters after trimming and normalization. Literal prefix of the normalized title. Escape regex metacharacters before building an anchored query. |
| `sort` | `updated_desc` (default), `created_desc`, `created_asc` |

Filters are optional and combined with AND. Reject unknown keys and repeated values. Use one-based offset pagination and order by requested timestamp followed by ID in the same direction. Return an empty array for a page beyond available results. Counts and pages can shift during concurrent changes. Service list is unpaginated for the small catalog.

## Response schemas

| DTO | Fields |
| --- | --- |
| Health | `{status:"ok"}` |
| UserRef | `{id, displayName}` |
| AuthContext | `{user:{id, displayName, email, role}, csrfToken, expiresAt}`, role `member` or `admin` |
| Service | `{id, name, createdAt, updatedAt}` |
| IncidentSummary | `{id, serviceId, title, severity, environment, status, createdBy:UserRef, assignee:UserRef|null, createdAt, updatedAt, closedAt:date|null, resolvedAt:date|null, version}` |
| IncidentDetail | IncidentSummary plus `{description, resolution:Resolution|null, previousResolution:Resolution|null, timeline:Event[], timelineTruncated:boolean}` |
| Resolution | `{notes, resolvedAt, resolvedBy:UserRef}` |
| Event | `{version, at, actor:UserRef, type, detail}`. Detail follows the [model](DATA_MODEL.md#atomic-writes-and-retention), with nested resolution actors serialized as UserRef. |
| PageMeta | `{page, limit, total, totalPages}`, all integers. Total pages is zero for no matches. |
| Dashboard | `{asOf, windowStart, windowEnd, activeCount, activeBySeverity:{SEV1,SEV2,SEV3,SEV4}, resolvedCount, meanResolutionMinutes:number|null, resolvedByDay:[{date,count}]}`. Dates within `resolvedByDay` use `YYYY-MM-DD` UTC. |

Use the service catalog to resolve current service names. Do not send hashes, raw session cookies, internal deletion fields, or database diagnostics in the DTOs.

## Dashboard metrics

`asOf` is captured when the dashboard request enters the API. `windowStart` is UTC midnight six dates before `asOf` and `windowEnd` is the next UTC midnight. The resolution window is inclusive at the start and exclusive at the end. `resolvedByDay` contains exactly seven ascending dates, including zero-count dates.

`activeCount` and `activeBySeverity` cover Open and Investigating incidents across all dates. `resolvedCount` and the trend cover Resolved and Closed incidents whose current `resolution.resolvedAt` falls in the window. The mean uses minutes from original creation to current resolution for those same incidents, rounded to one decimal. With no qualifying resolutions, the count is zero and the mean is `null`. Every metric excludes soft-deleted records. Reopened incidents contribute to the active counts until resolved again.

The dashboard requests recent incidents separately with `GET /incidents?sort=created_desc&limit=5`. The incident list contract supplies the descending creation date and ID order. See the [metric rules](DATA_MODEL.md#dashboard-metric-rules) for read consistency.

## Concurrency and error mapping

Incident detail responses use strong `ETag: "incident:<id>:v<version>"` for the stable JSON representation. The client submits the last seen tag verbatim in `If-Match`. Accept exactly one strong OpsTrack incident tag. Missing tags yield `428`. Weak tags, wildcards, malformed tags, and tag lists yield `400`. Well-formed mismatches yield `412`. After authentication, request guards, and input validation, a missing or deleted target yields `404`. Re-check visibility if a conditional write loses a race. [HTTP preconditions](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match), [HTTP 428](https://www.rfc-editor.org/rfc/rfc6585.html#section-3)

~~~mermaid
sequenceDiagram
    participant A as Responder A
    participant B as Responder B
    participant API as Incident API
    participant DB as MongoDB
    A->>API: GET incident detail
    API-->>A: 200 with strong ETag for version n
    B->>API: GET the same incident detail
    API-->>B: 200 with the same ETag
    A->>API: PATCH with If-Match for version n
    B->>API: PATCH with If-Match for version n
    API->>DB: Both requests read the visible incident
    DB-->>API: Both reads see version n
    Note over API,DB: Validate both edits against version n
    API->>DB: A updates if visible and version equals n
    Note over API,DB: Atomically set fields, increment version, and append one event<br/>Keep the latest 100 events
    DB-->>API: Updated incident at version n+1
    API-->>A: 200 with new strong ETag
    API->>DB: B updates if visible and version equals n
    DB-->>API: Zero matching documents
    API->>DB: Recheck whether the incident is visible
    alt Still visible
        API-->>B: 412 STALE_VERSION, with zero writes by B
    else Removed or absent
        API-->>B: 404, with zero writes by B
    end
~~~

Existing-incident writes check visibility before the precondition and evaluate workflow and ownership rules against the matched version. Admin-only routes verify the role before accessing the target.

| Status | Codes and conditions |
| --- | --- |
| `400` | `INVALID_JSON`, `INVALID_ID`, `INVALID_IF_MATCH` |
| `401` | `INVALID_CREDENTIALS` for rejected login, or `AUTH_REQUIRED` for absent, invalid, revoked, or expired session |
| `403` | `FORBIDDEN` for role or assignment ownership, `ORIGIN_DENIED` for origin, `CSRF_REJECTED` for missing or invalid CSRF header or login intent |
| `404` | `NOT_FOUND` for absent routes or inaccessible/deleted resources |
| `409` | `ALREADY_AUTHENTICATED`, `SERVICE_NAME_EXISTS`, `INVALID_TRANSITION`, `INCIDENT_CLOSED`, `ASSIGNMENT_CONFLICT` |
| `412` | `STALE_VERSION`. Fetch detail before retrying. |
| `413` | `PAYLOAD_TOO_LARGE` |
| `415` | `UNSUPPORTED_MEDIA_TYPE` |
| `422` | `VALIDATION_FAILED` for body/query schemas, `INVALID_SERVICE` for missing service reference, `NO_CHANGE` for a no-op incident edit |
| `428` | `PRECONDITION_REQUIRED` |
| `429` | `LOGIN_THROTTLED` with `Retry-After` |
| `500` | `INTERNAL_ERROR` for unexpected faults |
| `503` | `DATABASE_UNAVAILABLE` for readiness and database-dependent requests during outage |

## Examples

Resolve an Investigating incident using its current tag. The cookie is sent automatically by the same-origin browser.

~~~http
POST /api/v1/incidents/111111111111111111111111/transitions
Origin: http://127.0.0.1:5173
Content-Type: application/json
X-CSRF-Token: <session-csrf-token>
If-Match: "incident:111111111111111111111111:v2"

{"to":"resolved","notes":"Rolled back the gateway configuration."}
~~~

The API responds `200` with the full IncidentDetail in `data` and `ETag: "incident:111111111111111111111111:v3"`. A second request using the old tag gets the following response.

~~~http
HTTP/1.1 412 Precondition Failed
Content-Type: application/json

{"error":{"code":"STALE_VERSION","message":"The incident changed. Reload it before trying again.","requestId":"example-request"}}
~~~

An incident query with no matches returns a normal empty page.

~~~http
GET /api/v1/incidents?status=open&sort=updated_desc&page=1&limit=20

HTTP/1.1 200 OK
Content-Type: application/json

{"data":[],"meta":{"page":1,"limit":20,"total":0,"totalPages":0}}
~~~
