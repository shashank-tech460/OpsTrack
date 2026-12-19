# OpsTrack test plan

This plan defines the verification gates. Recorded phase results are in the [progress tracker](../CODEX_PROGRESS.md).

## Unit tests — Vitest

| Area | Required cases |
| --- | --- |
| Incident rules | Every transition in the matrix. Initial Open state. Trim and reject whitespace-only notes. Resolve with a fixed server clock, preserve resolution on close, and copy and clear resolution on reopen. Reject workflow edits on Closed. |
| Validation | Strict schemas and unknown fields, length limits, valid and invalid IDs, required incident environment, repeated query values, sort allowlist, and literal punctuation in title-prefix search. |
| Permissions | Member and admin operations, claim and release rules, inactive user, empty or reused assignment, and admin-only soft deletion. |
| Sessions and CSRF | Time comparisons at exact expiry, token shape and binding to one session, origin validation, wrong or missing CSRF, and password hash/verify with wrong-password rejection. |
| Dashboard | UTC boundaries at both ends of the window, seven zero-filled dates, reopen and delete effects, severity counts, and a null mean for zero matching resolutions. |

## API integration — Vitest, Supertest, and MongoDB

- Exercise all endpoint groups and verify status codes, response schemas, cookies, ETags, and error envelopes. Include invalid JSON, invalid queries, unsupported media types, oversized requests, unknown IDs, and a sanitized unexpected error.
- Provision a member and admin in the isolated database. Verify login, persistence across an API restart, revocation on logout, expiration even while the TTL row exists, current-role lookup, throttling, and absence of sensitive fields in JSON or logs.
- Reject a foreign or missing origin, forged CSRF, and cross-session token reuse. Verify the new session token differs from the old one and a prior session token cannot authorize after logout. Check development cookie flags and inspect the production HTTPS cookie header with a trusted test proxy configuration.
- Create and rename a service, reject normalized duplicate names, block member catalog writes, and show that the original incident service ID remains valid.
- Persist an incident through report, claim, investigate, resolve, reopen, resolve, and close. Verify admin-only removal, no further workflow edits on Closed, and direct API enforcement independent of the UI.
- Report and edit an incident with the affected environment. Verify it persists and appears in list and detail responses. Combine the environment filter with service, severity, status, and title-prefix search.
- Send two concurrent mutations with the same valid tag. Assert one success, one `412` where the incident remains visible, one version increment, and exactly one sequenced event. Race an edit against soft deletion and assert that only one write wins. Verify `428` for missing tags and `400` for malformed tags.
- Exceed 100 events on one document and verify the oldest event is removed atomically, the retained event sequence is contiguous, the truncation flag is set, and the most recent prior resolution survives eviction.
- Verify soft-deleted incidents vanish from detail, queries, pagination totals, and dashboard data even though the database row and audit event remain. Verify stable tie sorting and UTC metrics using fixed timestamps.
- Inject a database outage response and exercise a deliberately unreachable test-only MongoDB address separately from the live service. Verify fail-closed behavior, sanitized `503` at runtime, no false success or cookie clearing, and independent liveness/readiness. If an interrupted write may have committed, verify the client reloads before resubmission.

## Browser workflows — Playwright

Run `npm run test:e2e` with installed Microsoft Edge. The suite serves the built web bundle and the production route initialization for Express authentication, services, and incidents from one loopback origin. It uses generated MongoDB namespaces and runtime-only synthetic credentials. Phase 07B extends the authentication, status, and shell coverage with service create and rename, incident reporting, combined filters, pagination, browser history, stale response handling, and desktop and mobile checks. Browser request intercepts cover failure paths, including loss of an incident creation response after the API committed the report.

The following workflows are acceptance gates for the remaining feature screens.

1. Sign in as a member, report an incident, claim it, investigate, resolve, reopen, resolve again, and close. Reload and verify the saved detail, timeline, and read-only UI for the closed incident.
2. Sign in as an admin, rename a service, verify the existing incident shows the new name, and soft-delete an error record. Sign in as a member and check the list and dashboard omit it and admin actions are inaccessible.
3. Open the same incident in two contexts, save from one, and verify the other reports a conflict and lets the user reload without losing unsaved input.
4. Verify filter, search, pagination, sign-out, representative empty and error states, and basic keyboard navigation. Run Chromium locally with one worker to fit available memory. Add more browser coverage if capacity allows.

## Database isolation

Use the existing loopback MongoDB service in local testing and a disposable MongoDB 8.0 service in CI. Docker is optional locally. Resolve test connections from an explicit `MONGODB_TEST_URI` for a loopback test server and inject a fresh `opstrack_test_<random-hex>` database name per test run, separate for API and browser suites. Reject missing, non-loopback, or development/production database configuration instead of falling back. Verify the effective connection's database name matches the generated name exactly before fixtures, writes, or cleanup. If enabled, cleanup drops only the namespace created by that run after its clients close. Seed synthetic records and use distinct fixtures per test. Tests must never touch `opstrack_dev` or stop the local MongoDB service.

## Final acceptance gates

- A clean checkout installs from its lockfile and passes type checks, build, unit and API suites, and the core Chromium workflows. CI runs the same gates against isolated data.
- The candidate can demonstrate persistence, the permission boundary, concurrent write rejection, and the incident lifecycle using synthetic data.
- The README documents setup, run and test commands, known tradeoffs, demo evidence, and actual Code0 activities. Record real outputs and the public repository link during submission preparation.
