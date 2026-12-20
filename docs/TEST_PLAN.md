# OpsTrack test plan

This plan defines the verification gates. The [test report](TEST_REPORT.md) records the final local candidate results and the [acceptance plan](ACCEPTANCE_TEST_PLAN.md) maps evidence to individual release gates.

## Unit tests — Vitest

| Area | Required cases |
| --- | --- |
| Incident rules | Every transition in the matrix. Initial Open state. Trim and reject whitespace-only notes. Resolve with a fixed server clock, preserve resolution on close, and copy and clear resolution on reopen. Reject workflow edits on Closed. |
| Validation | Strict schemas and unknown fields, length limits, valid and invalid IDs, required incident environment, repeated query values, sort allowlist, and literal punctuation in title-prefix search. |
| Permissions | Member and admin operations, claim and release rules, inactive user, empty or reused assignment, and admin-only soft deletion. |
| Sessions and CSRF | Time comparisons at exact expiry, token shape and binding to one session, origin validation, wrong or missing CSRF, and password hash/verify with wrong-password rejection. |

## API integration — Vitest, Supertest, and MongoDB

Run `npm test` from the repository root with a database-free loopback `MONGODB_TEST_URI` set in the current process or root `.env`. On Windows, run `scripts/Initialize-OpsTrack.ps1` in the same PowerShell session before the regression commands.

- Exercise all endpoint groups and verify status codes, response schemas, cookies, ETags, and error envelopes. Include invalid JSON, invalid queries, unsupported media types, oversized requests, unknown IDs, and a sanitized unexpected error.
- Provision a member and admin in the isolated database. Verify login, persistence across an API restart, revocation on logout, expiration even while the TTL row exists, current-role lookup, throttling, and absence of sensitive fields in JSON or logs.
- Reject a foreign or missing origin, forged CSRF, and cross-session token reuse. Verify the new session token differs from the old one and a prior session token cannot authorize after logout. Check development cookie flags and inspect the production HTTPS cookie header with a trusted test proxy configuration.
- Create and rename a service, reject normalized duplicate names, block member catalog writes, and show that the original incident service ID remains valid.
- Persist an incident through report, claim, investigate, resolve, reopen, resolve, and close. Verify admin-only removal, no further workflow edits on Closed, and direct API enforcement independent of the UI.
- Report and edit an incident with the affected environment. Verify it persists and appears in list and detail responses. Combine the environment filter with service, severity, status, and title-prefix search.
- Send two concurrent mutations with the same valid tag. Assert one success, one `412` where the incident remains visible, one version increment, and exactly one sequenced event. Race an edit against soft deletion and assert that only one write wins. Verify `428` for missing tags and `400` for malformed tags.
- Exceed 100 events on one document and verify the oldest event is removed atomically, the retained event sequence is contiguous, the truncation flag is set, and the most recent prior resolution survives eviction.
- Verify soft-deleted incidents vanish from detail, queries, pagination totals, and dashboard data even though the database row and audit event remain. Verify stable tie sorting and UTC metrics using fixed timestamps.
- Verify authenticated dashboard reads and the exact response shape. Exercise both UTC boundaries, seven zero-filled dates, active status and severity, reopen and delete effects, a weighted mean, and a null mean for zero qualifying resolutions. Verify the separate recent list applies its limit and deterministic ID tie break.
- Inject a database outage response and exercise a deliberately unreachable test-only MongoDB address separately from the live service. Verify fail-closed behavior, sanitized `503` at runtime, no false success or cookie clearing, and independent liveness/readiness. If an interrupted write may have committed, verify the client reloads before resubmission.

## Browser workflows — Playwright

Run `npm run test:e2e` from the repository root with `MONGODB_TEST_URI` set in the current shell or root `.env`. Scope `NODE_ENV=test` to the Vitest command if you set it. The browser command builds the production web bundle and serves it through the real Express routers in test mode on loopback HTTP. It uses generated MongoDB namespaces and runtime-only synthetic credentials. Browser request intercepts exercise delayed responses, validation feedback, invalid version headers, and responses lost after the server committed a write.

Windows defaults to installed Microsoft Edge. The Linux CI job explicitly sets `PLAYWRIGHT_CHANNEL=chromium` and installs the Chromium version from the lockfile with `node node_modules/@playwright/test/cli.js install --with-deps --no-shell chromium`. The Chromium channel uses the full browser in headless mode. Both suites run with one worker. The Windows PowerShell provisioning test runs only on Windows. The Node provisioning test runs on both platforms. [Playwright browser installation and channels](https://playwright.dev/docs/browsers)

The browser suites cover the following incident workflows.

1. Report an incident, open its detail from creation or the incident list, and edit the permitted fields. Reload to verify persistence and return to the original list filters and page.
2. Claim and release an incident as a member, verify a second member cannot release it, and verify an admin can release it. Investigate, resolve with notes, reopen, resolve again, and close. Reload to verify the prior resolution, persisted timeline, and terminal-state controls.
3. Save from two contexts to verify stale-version rejection, draft preservation, explicit review of the authoritative version, and no automatic replay. Cover a lost success response, failed reconciliation read, concurrent removal, stale admin removal, and session expiry during a mutation.
4. Verify admin confirmation and removal from detail and operational lists, including one-time success feedback across reload and history traversal. Verify keyboard focus, accessible form errors, keeping or discarding a report draft, and no horizontal overflow at a 390px viewport.
5. Review persisted dashboard totals, daily counts, and recent links. Verify empty data, independent retry, refresh after an incident changes, superseded reads, and expiry. Verify chart sizing at desktop and 390px and keyboard access to daily counts, including when the actual chart chunk is blocked.

Verify production CSP and secure cookie behavior separately with the compiled server in production mode behind an HTTPS proxy that overwrites forwarding headers. Use installed Edge, synthetic accounts, and isolated MongoDB. Check sign-in, navigation, session restoration after an API restart, logout and revocation, chart rendering, exact daily counts, and browser CSP violations. [Final compiled HTTPS evidence](TEST_REPORT.md#compiled-https-smoke)

The complete clean-checkout flow remains a final acceptance gate.

## Continuous integration

~~~mermaid
flowchart TD
    Start["Push to main, pull request to main, or manual dispatch"]
    Setup["Ubuntu runner, MongoDB service health check, Node setup, and npm ci"]
    Quality["TypeScript, ESLint, Prettier, and production build"]
    Mongo["Ping MongoDB through the compiled database module"]
    API["Run Vitest with NODE_ENV=test"]
    Browser["Install managed Chromium and run Playwright"]
    Outcome{"Playwright result"}
    Passed["Verification succeeded"]
    Failed["Verification failed<br/>Upload matching screenshots if present"]
    Start --> Setup --> Quality --> Mongo --> API --> Browser --> Outcome
    Outcome -->|Pass| Passed
    Outcome -->|Fail| Failed
~~~

Each job step gates the next. Screenshot upload applies to a failed Playwright test step.

- On pushes to `main`, pull requests targeting `main`, or manual dispatch, a single Ubuntu 24.04 job sets up Node.js 22.24.0, restores the npm cache keyed by `package-lock.json`, and runs `npm ci`. TypeScript, ESLint, Prettier, the production build, the backend suite, and the Chromium suite are sequential gates.
- The MongoDB 8.0 service has a container health check and binds its published port to runner loopback. After the build, a read-only ping through the compiled database module also verifies the runner-facing URI. Test fixtures generate all namespaces and credentials at runtime.
- GitHub Actions references use full upstream release commit SHAs with version comments. The MongoDB image uses a patch tag and registry digest. Verify each reference against its official upstream release before updating it. The workflow grants repository contents read access and disables checkout credential persistence. [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use)
- Playwright reports failures in the Actions log and annotations. The seven-day artifact includes only synthetic failure screenshots matching `test-results/e2e/**/test-failed-*.png`. Tracing is disabled because it can capture auth state, cookies, and request payloads.
- Validate workflow changes with `actionlint .github/workflows/ci.yml` when available. Phase 12B records the hosted Chromium runs and the failure screenshot artifact from the first run. [CI workflow](../.github/workflows/ci.yml) · [Phase 12B evidence](../CODEX_PROGRESS.md#phase-12b--public-github-release-and-hosted-ci)

## Database isolation

Use a running loopback MongoDB service locally and a disposable MongoDB 8.0 service in CI. Resolve test connections from an explicit, database-free `MONGODB_TEST_URI`. The helper assigns an `opstrack_test_<random-hex>` namespace to each backend integration fixture and each browser test, then validates the effective database name before seeding or cleanup. Fixtures drop only the allocated database and close their connections. The browser fixture also disconnects its IPC child and closes the loopback server. Developer and production databases are outside the test workflow.

## Final acceptance gates

- A clean checkout installs from its lockfile and passes type checks, build, unit and API suites, and the core Chromium workflows. CI runs the same gates against isolated data.
- The candidate can demonstrate persistence, the permission boundary, concurrent write rejection, and the incident lifecycle using synthetic data.
- The README documents setup, run and test commands, known tradeoffs, demo evidence, and actual Code0 activities. Record real outputs and the public repository link during submission preparation.
