# OpsTrack architecture

## Topology and repository

~~~mermaid
flowchart LR
    Browser["Browser / React UI"]
    Vite["Vite dev server / same-origin API proxy"]
    API["Express / REST, sessions, authorization"]
    DB[("Standalone MongoDB")]
    Contracts["Shared Zod contracts"]
    Browser -->|"Development: UI and /api"| Vite
    Vite -->|"/api"| API
    Browser -->|"Production HTTPS: UI and /api"| API
    API -->|"Queries and single-document writes"| DB
    Contracts -. "Input and DTO types" .-> Browser
    Contracts -. "Request validation" .-> API
~~~

Production uses a single origin with Express serving the built UI and API. If a TLS proxy terminates HTTPS, configure trust only for the actual proxy hop and keep the Node listener private. Development binds Vite and Express to loopback. Use `http://127.0.0.1:5173` as the browser origin and proxy `/api` to `127.0.0.1:4000`. Configure an exact `APP_ORIGIN` per environment and disable cross-origin API access.

| Path | Responsibility |
| --- | --- |
| `apps/web/` | React, Vite, strict TypeScript, React Router, Tailwind CSS, Lucide, and Recharts for the resolution chart. |
| `apps/api/` | Express and TypeScript routes, domain services, security middleware, Mongoose models, index setup, and production static hosting |
| `packages/contracts/` | Browser-safe Zod schemas and inferred types. Persistence and security code stay in the API. |
| `tests/e2e/` | Playwright workflow checks |
| `docs/` | Requirements, architecture, data, API, tests, and assessment evidence |
| `scripts/` | PowerShell environment initializer and local account provisioning |
| `.github/workflows/` | GitHub Actions quality and regression workflow |

Use npm workspaces and a root lockfile. React owns navigation and view states. Express owns authorization, validation, state transitions, query rules, and persistence. Keep domain logic callable from tests, with Mongoose at the data boundary. MongoDB 8.0 standalone is sufficient because a change to an incident and its timeline takes one document write. Docker and replica-set features are optional infrastructure. [MongoDB atomic writes](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

An incident records the affected environment as `production`, `staging`, or `development`. Clients can edit and filter by that field. The API process continues to use `NODE_ENV` for runtime settings.

## Authentication and authorization

- Accounts are created by a local operator command with explicit member/admin role and a masked password prompt. Operate it against the selected OpsTrack database. Require a unique normalized email and refuse duplicate creation. No default credentials, public registration, or HTTP admin provisioning. Synthetic seed data may create demo accounts only in an explicitly selected development or test database, using operator-provided passwords.
- Prefer Argon2id with at least 19 MiB, two iterations, and one lane. Check the selected package on Windows x64 and Node.js 22.17.1 at implementation start with an install, hash, and verify smoke test. The upstream package documents x64 Windows prebuilt binaries. If the smoke test fails, choose asynchronous Node `crypto.scrypt` for the build with `N=2^17`, `r=8`, `p=1`, at least 16 random salt bytes, a 64-byte derived key, and `maxmem=256 MiB`. Store the algorithm and parameters with the digest and compare equal-length scrypt results with `timingSafeEqual`. Choose the write algorithm before provisioning accounts. Fail explicitly on unsupported stored formats. [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [node-argon2 binaries](https://github.com/ranisalt/node-argon2#prebuilt-binaries), [Node.js scrypt API](https://nodejs.org/download/release/v22.17.1/docs/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback)
- Regenerate a fresh random 32-byte opaque ID on sign-in. Express-session signs it with the configured 32-byte secret and stores it in the cookie. The MongoDB adapter stores its SHA-256 digest and the session metadata using the existing database connection. A session has a fixed eight-hour lifetime with no sliding renewal. Check expiry on each authenticated request and load the current active user and role. Logout deletes the current session record and clears its cookie. Disabling a user blocks future authenticated requests. An operator that re-enables a user must first revoke that user's existing sessions. Requests already authorized may finish during concurrent revocation. MongoDB TTL removes expired rows eventually. [Express session middleware](https://expressjs.com/en/resources/middleware/session/), [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [MongoDB TTL indexes](https://www.mongodb.com/docs/manual/core/index-ttl/)
- Set `HttpOnly`, `SameSite=Lax`, `Path=/`, no `Domain`, and an eight-hour lifetime. Use `opstrack_sid` on HTTP loopback in development and `__Host-opstrack_sid` with `Secure` in HTTPS production. Production trusts forwarding headers only from the immediate peer configured by `TRUSTED_PROXY_IP`. The HTTPS proxy must overwrite incoming forwarding headers. Logout clears the cookie with matching scope and flags. Serve API responses with `Cache-Control: no-store`. [Express proxy settings](https://expressjs.com/en/guide/behind-proxies/)
- Require the exact configured `Origin` on all unsafe API requests, including login. Login additionally requires a fixed `X-OpsTrack-Intent: login` header and JSON, to prevent form-based login CSRF. Reject login with a valid authenticated session with `409 ALREADY_AUTHENTICATED`. For every authenticated mutation, require `X-CSRF-Token` matching a separate session-bound random 32-byte token. Return it only with login and `GET /auth/me`, keep it in frontend memory, and regenerate it on each new session. Logout or expiry invalidates it with the session. Keep safe methods read-only. [OWASP CSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
- Members and admins can view records, report and update active incidents, claim unassigned incidents for themselves, release their own assignments, and run lifecycle transitions. Admins may also release someone else's assignment, create or rename services, and soft-delete incidents including erroneous closed records. Closed incidents reject workflow and assignment changes. Authorization uses the server-side role on each request.

## Security boundaries and failure handling

- Normalize login email and count up to 10 requests that reach the login limiter per Express source key in a 15-minute window. Successful requests consume the same budget as failed requests. The limiter uses in-process counters and the library's default IPv6 subnet grouping. A separate process-wide cap allows two credential lookups and verifications in flight. Both limits return `429` with `Retry-After`. The concurrency cap advises one second. Use a generic invalid-credentials response and perform password verification work for missing or inactive accounts.
- Accept JSON bodies up to 32 KiB and reject unknown fields. Build MongoDB filters from parsed primitives, and escape search input as a literal prefix. Apply security headers in production, including a same-origin content policy and frame protection. Never return stack traces, database errors, passwords, cookies, or CSRF tokens in logs. Include a server-generated request ID in errors and sanitized logs.
- Fail startup if config, database connection, or required index creation fails. Use one connection with Mongoose buffering disabled and short MongoDB timeouts (2 seconds for server selection and 5 seconds for socket I/O). At runtime, readiness returns `503` if MongoDB does not answer and liveness stays `200`. Database-dependent routes fail closed with `503 DATABASE_UNAVAILABLE`. Leave cookies intact on infrastructure errors.
- A network interruption can leave an in-flight write outcome unknown. Keep dirty UI input, reload the incident after reconnecting, and compare it before resubmitting. Do not retry writes automatically. For a stale version, load the current record and let the user reapply the desired change.
- Keep local demo data synthetic and environment secrets out of Git.

## Frontend foundation

- `routes/` defines canonical paths and allowlisted post-login destinations. The root opens the protected workspace. `layouts/` provides the public sign-in and status frame and the authenticated workspace shell. The existing health screen is public at `/status`.
- `auth/` owns session restoration, login/logout, route guards, and the current user through React context. The browser holds the HTTP-only session cookie. The frontend keeps the CSRF token only in memory, rechecks the session when the document becomes visible, and clears the session on an authenticated `AUTH_REQUIRED` response or when its fixed lifetime elapses. A session-check outage has an explicit retry. The API enforces roles independently of navigation.
- `api/` owns same-origin JSON requests, shared schema validation, scoped CSRF headers, error codes and request IDs, caller cancellation, and request timeouts. Incident list reads validate the complete `data` and `meta` envelope. The incident API module validates strong ETags on detail responses and sends the last server tag verbatim as `If-Match` for edit, assignment, transition, and removal requests.
- `components/ui/` defines the Tailwind primitives for buttons, labeled native fields, cards, badges, notices, and empty states. Mobile navigation, service editing, and incident dialogs use native modals. `features/` holds health, service management, incident browsing, reporting and detail, and the dashboard.
- The shared catalog reader resolves service names by ID. Reads stay local to each screen and cancel superseded requests. Incident list and detail links preserve supported filters, sort, and page through URL parameters. Only valid incident detail IDs join the sign-in return-path allowlist.
- Incident actions reflect the signed-in role, ownership, and lifecycle matrix. The detail screen blocks repeat writes while a request is pending. `412` and unconfirmed outcomes require a read of authoritative state and an explicit review before the user can submit again. Edit drafts keep only locally changed fields, and the review shows their latest server values alongside the draft. The client never replays an incident write automatically. `404` switches the detail to an unavailable state.
- Successful removal replaces the detail entry with its filtered list destination. The list consumes a generic success notice from memory on arrival, so browser history carries no notification or incident title.
- On the report screen, **Back to incidents** opens a native discard dialog when any field has a meaningful value. Keep editing and Escape restore focus to the Back link and preserve the draft. Confirmed discard and pristine forms return to the filtered list. The explicit Back action is unavailable while submission is pending. An uncertain result still requires checking the list before resubmission.
- Browser startup configures the shared Zod validator to interpret schemas directly, avoiding the runtime code-generation probe under production CSP. [Zod CSP guidance](https://zod.dev/compile#content-security-policy)

## Dashboard

- The dashboard router mounts with the core API routes and reuses the authenticated read guards. It passes a request timestamp to the metrics module and returns the shared Dashboard response through the standard envelope.
- Two parallel MongoDB aggregations filter by visible status and resolution date using fields covered by the existing incident indexes. Aggregations return up to four severity totals and seven UTC day totals with summed resolution durations. The API computes the weighted mean from those durations and fills missing dates with zero. [Metric rules](DATA_MODEL.md#dashboard-metric-rules)
- The dashboard validates metrics and the bounded recent list with the existing session client. Each read can be retried independently. Refresh supersedes earlier reads. Recharts loads with the resolution chart. A local error boundary keeps chart failures inside that visual and directs users to the keyboard-accessible table of exact daily counts.

## Known limitations

| Limitation | Impact |
| --- | --- |
| Single API process and standalone MongoDB | A database outage makes the application unavailable. Login rate-limit counters reset with the API process. |
| Title-prefix search and offset pagination | A search starts at the beginning of the title. Concurrent edits can shift records between pages. |
| Timeline retains 100 events | Older changes fall out of the detail view. The most recent previous resolution remains available separately. |
| Drafts live in the open incident form | Refreshing incident data through conflict recovery preserves draft fields. A report draft has discard confirmation on its explicit **Back to incidents** action. Reload, browser Back or Forward away from the form, workspace navigation, and session expiry can clear the draft without a confirmation. |
| Soft deletion with no restore interface | An admin removal hides a record from the application. The underlying record still occupies database storage. |
| Dashboard uses current incident data and separate reads | Reopening or deleting an incident can change past dates. A concurrent mutation can affect one dashboard read before another. |

See the [data model](DATA_MODEL.md) for consistency and the [API contract](API_CONTRACT.md) for schemas and status codes.
