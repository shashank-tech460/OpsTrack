# OpsTrack

OpsTrack is a MERN incident tracker for a single cloud operations team. It gives responders a shared place to report, prioritize, investigate, and resolve service disruptions. The incident record keeps ownership, resolution notes, and activity together so the next responder can see what happened and pick up the work.

![OpsTrack dashboard with incident counts, a seven-day resolution chart, and recent reports](docs/screenshots/dashboard.png)

## Application screenshots

These Microsoft Edge captures show the compiled application with fictional cloud operations data.

| View                                                                  | What it shows                                                              |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| [Incident list](docs/screenshots/incident-list.png)                   | Title search, filters, and a table with severity, status, and ownership.   |
| [Incident detail](docs/screenshots/incident-detail.png)               | Assignment, incident context, resolution notes, and the activity timeline. |
| [Service management](docs/screenshots/service-management.png)         | The admin catalog and service rename actions.                              |
| [Mobile incident detail](docs/screenshots/mobile-incident-detail.png) | Responsive incident actions and resolution notes at a 390px viewport.      |

## Features and roles

- **Authentication and access.** Locally provisioned accounts sign in to a role-aware workspace. The API enforces member and administrator permissions.
- **Service catalog.** Administrators create and rename services. Incidents keep their existing service references across renames.
- **Incident reporting and browsing.** Record an affected service, environment, severity, and description. Browse using title-prefix search, filters, sorting, and pagination that persist in the URL.
- **Ownership and lifecycle.** Claim an unassigned incident, investigate, resolve with notes, reopen a recurrence, or close after resolution. The detail view preserves the latest previous resolution and a timestamped activity timeline.
- **Operational dashboard.** Review active workload by severity, seven UTC dates of resolutions, mean resolution time, and the five latest visible reports. A table provides the exact chart values.
- **Safe updates.** Incident writes require the last read version. After a conflict or an unconfirmed write, the UI asks the responder to refresh and review the current record before trying again.

| Role          | Principal workflow                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Member        | Review the dashboard and incident list, report an incident, claim it or release their own assignment, and manage its lifecycle.                |
| Administrator | Do everything a member can do, create and rename services, release another responder’s assignment, and soft-remove erroneous incident records. |

## Stack and architecture

| Layer               | Technologies                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------ |
| Web                 | React, TypeScript, Vite, React Router, Tailwind CSS, Lucide, Recharts                      |
| API and persistence | Node.js, Express, Mongoose, MongoDB, express-session, Helmet, express-rate-limit, Argon2id |
| Shared validation   | Zod schemas and TypeScript types in `packages/contracts`                                   |
| Verification        | Vitest, Supertest, Playwright, ESLint, Prettier, GitHub Actions                            |

```mermaid
flowchart LR
    Browser["React browser UI"]
    API["Express /api/v1"]
    DB[("MongoDB")]
    Contracts["Shared Zod contracts"]
    Browser -->|"Same-origin requests"| API
    API -->|"Mongoose"| DB
    Contracts -.-> Browser
    Contracts -.-> API
```

In development, Vite serves `apps/web` and forwards `/api` to `apps/api`. In production, an HTTPS reverse proxy fronts a private Express listener that serves the compiled web app and API on one origin. [Architecture](docs/ARCHITECTURE.md)

## Local setup

- **Node.js 22.17.1 or later in the 22.x line** and **npm 10.9.2 or later in the 10.x line**. Local verification used Node.js 22.17.1 and npm 10.9.2.
- **MongoDB 8.0** is the supported standalone baseline. Start it on `127.0.0.1:27017` for the commands below. Local regression also ran against MongoDB 8.2.5.
- **Windows PowerShell 5.1 or later** for the setup and masked provisioning commands. Use installed Microsoft Edge for the Windows browser suite.

From the repository root, initialize project-local caches and temporary directories, install the locked dependencies, and create the local configuration files if needed.

```powershell
& .\scripts\Initialize-OpsTrack.ps1
npm ci
if (-not (Test-Path -LiteralPath 'apps/api/.env')) {
    $opsTrackSessionSecret = 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))' | node -
    if ($LASTEXITCODE -ne 0) { throw 'Could not generate the OpsTrack session secret.' }
    $opsTrackEnv = (Get-Content -LiteralPath 'apps/api/.env.example' -Raw).Replace('SESSION_SECRET=', "SESSION_SECRET=$opsTrackSessionSecret")
    [System.IO.File]::WriteAllText((Join-Path (Get-Location).ProviderPath 'apps/api/.env'), $opsTrackEnv)
    Remove-Variable opsTrackSessionSecret, opsTrackEnv
}
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
```

### Environment configuration

| Setting                          | Local configuration and purpose                                                                                                              |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`, `HOST`, `PORT`       | The API template uses `development` and binds Express to `127.0.0.1:4000`.                                                                   |
| `APP_ORIGIN`                     | Use `http://127.0.0.1:5173` for Vite. Browser mutations must use the exact configured origin.                                                |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Select the MongoDB server and database in the API template. Development requires `opstrack_dev`. Use a local instance allocated to OpsTrack. |
| `SESSION_SECRET`                 | Required 32 random bytes encoded as base64url. Keep the generated value private and stable across restarts.                                  |
| `TRUSTED_PROXY_IP`               | Production only. Set it to the directly connected HTTPS reverse proxy’s IP.                                                                  |
| `MONGODB_TEST_URI`               | Set in the root test template. Use a database-free loopback URI. Test runners allocate their own guarded database names.                     |

The project ignores local `.env` files. Use the checked-in templates to review settings. [API template](apps/api/.env.example) · [Test template](.env.example)

### Provision accounts and try a workflow

Use the demo flags against the dedicated local OpsTrack development database. Demo provisioning requires a non-production configuration and a database-free loopback MongoDB URI. The script creates `demo.admin@example.test` and `demo.member@example.test`. Enter a password at each masked prompt. The script requires at least 12 Unicode characters and at most 128 UTF-8 bytes. Provisioning is create-only.

```powershell
& .\scripts\Provision-OpsTrackUser.ps1 -Demo -Role admin
& .\scripts\Provision-OpsTrackUser.ps1 -Demo -Role member
```

For custom local accounts, use the same script with `-Role`, `-Email`, and `-DisplayName` in place of `-Demo`.

1. Start development mode and sign in as the demo administrator. In **Services**, add fictional entries such as **Edge Gateway** and **Telemetry Pipeline**.
2. Sign out and sign in as the demo member. Report a **SEV2** staging incident for **Edge Gateway**, then claim it, investigate, and resolve it with notes. Reopen and resolve again to see the previous resolution. Close it to finish the workflow.
3. Add another synthetic report and leave it Open. Review the incident filters, activity timeline, and dashboard. Sign back in as the administrator to demonstrate service renaming or soft removal.

### Run locally or behind HTTPS

For local development, run from the repository root and open `http://127.0.0.1:5173`. The public `/status` page shows API liveness and MongoDB readiness.

```powershell
npm run dev
```

For a production build, configure the API process with `NODE_ENV=production`, its exact public HTTPS `APP_ORIGIN`, the direct proxy’s `TRUSTED_PROXY_IP`, a stable `SESSION_SECRET`, and MongoDB settings for a distinct deployment database. Keep the Express listener private and have the proxy overwrite client-supplied forwarding headers. Route the web UI and API through that HTTPS origin.

```powershell
npm run build
npm start
```

## Testing and continuous integration

Run from the repository root after setting up MongoDB. On Windows, run the initializer in the same PowerShell session.

```powershell
npm run typecheck
npm run lint
npm run format:check
npm run build
npm test
npm run test:e2e
```

`npm test` runs the Vitest unit and Supertest API integration suites. `npm run test:e2e` uses the compiled web bundle and real Express routes in test mode. Both suites use synthetic accounts and generated `opstrack_test_*` databases that they clean up. Playwright defaults to installed Edge on Windows and managed Chromium on Linux. The test plan lists the Linux browser installation command. [Test plan](docs/TEST_PLAN.md)

GitHub Actions runs on pushes to `main`, pull requests targeting `main`, and manual dispatch. The Ubuntu job installs locked dependencies and Playwright Chromium, checks quality and the build, and runs both suites with a dedicated MongoDB service. Failed browser cases can upload screenshots for seven days. The workflow configuration was verified locally. **Hosted CI execution and clean-checkout verification are pending.** [Workflow](.github/workflows/ci.yml)

**Recorded local results.** 85/85 backend tests passed. The latest full Edge run passed 40/41. After a test-only locator correction, targeted reruns passed all three affected cases, providing passing evidence for 41/41 cases. The compiled operator walkthrough and production HTTPS smoke also passed. [Phase 10 results](CODEX_PROGRESS.md#phase-10--comprehensive-qa-and-ci) · [HTTPS smoke](CODEX_PROGRESS.md#phase-09b--independent-review-verification-and-defect-correction)

## Security and data integrity

- MongoDB stores revocable sessions with a fixed eight-hour lifetime. Production uses a Secure, HttpOnly, host-only cookie. Passwords are hashed with Argon2id.
- Exact-origin checks and session-bound CSRF tokens protect authenticated mutations. Login uses an origin check and a dedicated intent header. Express validates input and enforces roles and ownership on the server.
- Strong ETags and `If-Match` protect existing incidents from conflicting updates. MongoDB commits the incident change, version increment, and timeline event in one document write.
- Admin soft removal hides the incident from operational views and metrics while retaining the record in MongoDB.

## Code0 experience

Four activities from the Code0 VS Code extension were independently verified. Regular Codex CLI handled the main implementation, review corrections, and test execution.

| Task                                     | Code0 contribution                                                                                                                                                                | Independent verification and outcome                                                                                                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture planning                    | Proposed the single-team MERN layout, shared contracts, session controls, and atomic incident writes.                                                                             | Phase 02B checked the proposal against the agreed lifecycle and runtime constraints. The architecture adopted the topology and refined session and concurrency rules.                                                |
| Core API planning and partial contract   | Supplied a catalog and incident plan and wrote the initial shared service schema and export. The candidate reported that Auto and Normal modes failed to write the service model. | Phase 05B verified the starting contract and exercised normalization, stable references, and concurrency in isolated MongoDB. The shared contract was retained and refined. Regular Codex CLI completed the backend. |
| Frontend workflow design                 | Reviewed pagination, login return paths, local drafts, ETags, and request handling in read-only mode.                                                                             | Regular Codex CLI checked the baseline and implemented and tested filtered navigation, conditional updates, and explicit recovery for uncertain writes.                                                              |
| Security and production readiness review | Reviewed chart failure handling, removal feedback, report draft navigation, and the production CSP verification gap in read-only mode.                                            | Regular Codex CLI reproduced the three UI issues in Edge, implemented fixes, and verified them with browser tests and a compiled HTTPS smoke.                                                                        |

[Detailed Code0 evidence](docs/CODE0_USAGE.md)

## Known limitations

- **Single-team MVP.** Incidents are reported by people. Live infrastructure monitoring and alert ingestion are outside the scope.
- **Bounded history.** Each incident retains its latest 100 activity events and its latest previous resolution. Admin soft removal has no restore screen.
- **Browsing and drafts.** Concurrent changes can shift records between offset-based pages. Drafts live in the open form. Incident conflict recovery retains edits, and the report’s explicit Back action prompts before discarding. Reload, other navigation, or session expiry can clear a draft.
- **Dashboard semantics.** The seven UTC dates reflect each visible incident’s current resolution. Reopening or removing an incident can change a past count. Mean resolution time runs from original report to current resolution. Separate reads can show concurrent changes at different points in time.
- **Single-process throttling.** Login rate-limit counters are in memory and reset on restart.
- **Recorded build and audit findings.** The build passes with two Rollup warnings about Zod annotations. The latest audit found zero production dependency vulnerabilities and two moderate development-tool findings in the ESLint/minimatch chain. [Recorded checks](CODEX_PROGRESS.md#phase-10--comprehensive-qa-and-ci)

## Supporting documentation

- [Requirements and workflows](docs/REQUIREMENTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md)
- [API contract](docs/API_CONTRACT.md) · [Test plan](docs/TEST_PLAN.md)
- [Code0 evidence](docs/CODE0_USAGE.md) · [Progress log](CODEX_PROGRESS.md) · [Assessment checklist](ASSESSMENT_CHECKLIST.md)

## Author

Shashank
