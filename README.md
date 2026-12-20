# OpsTrack

OpsTrack is a MERN incident tracker for a single cloud operations team. When reports, ownership, and resolution notes are scattered across chat and handoff documents, responders can lose track of what changed. OpsTrack keeps those details in one incident record, with a dashboard for active workload and recent resolutions.

![OpsTrack dashboard with active incidents, recent reports, severity counts, and a seven-day resolution chart](docs/screenshots/dashboard.png)

[Features](#features-and-roles) · [Screenshots](#application-screenshots) · [Local setup](#local-setup) · [Testing](#testing-and-continuous-integration) · [Code0](#code0-experience)

## Features and roles

- **Report and prioritize.** Record the affected service, environment, severity, and impact. Search by title prefix and share the filtered list URL.
- **Coordinate incidents.** Claim or release assignments, record resolution notes, reopen recurrences, and see who changed the incident in its activity timeline.
- **Review operations.** See active incidents by severity, resolutions across seven UTC dates, mean resolution time, and the five latest visible reports. The chart has a table of exact counts.
- **Recover from conflicts.** If another responder saves first or a request outcome is uncertain, refresh and review the persisted incident before trying again.

| Role          | Permissions                                                                                                                                    |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Member        | Browse the workspace, report and edit incidents, claim unassigned work, release their own assignment, and apply allowed lifecycle transitions. |
| Administrator | All member permissions, plus service creation and renaming, release of any assignment, and soft removal of incidents.                          |

### Incident lifecycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Open: Report
    Open --> Investigating: Start investigation
    Open --> Resolved: Resolve with notes
    Investigating --> Resolved: Resolve with notes
    Resolved --> Investigating: Reopen
    Resolved --> Closed: Close
```

Reopening moves the current resolution to the latest previous resolution. Closed incidents reject workflow, edit, and assignment changes. Administrators can still soft-remove them. [Lifecycle rules and retention](docs/DATA_MODEL.md#transition-matrix)

## Application screenshots

The compiled app was captured in Microsoft Edge with fictional incidents, accounts, and services. Desktop uses a 1440px viewport and mobile uses 390px.

| Desktop                                                                                                                                                                         | Mobile                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| [Sign-in](docs/screenshots/sign-in.png) · [Dashboard](docs/screenshots/dashboard.png) · [Incident list](docs/screenshots/incident-list.png)                                     | [Dashboard](docs/screenshots/mobile-dashboard.png)             |
| [Report incident](docs/screenshots/incident-report.png) · [Incident detail](docs/screenshots/incident-detail.png) · [Activity timeline](docs/screenshots/incident-timeline.png) | [Incident list](docs/screenshots/mobile-incident-list.png)     |
| [Service management](docs/screenshots/service-management.png)                                                                                                                   | [Incident detail](docs/screenshots/mobile-incident-detail.png) |

<details>
<summary>Preview the mobile dashboard</summary>

<img src="docs/screenshots/mobile-dashboard.png" width="300" alt="Mobile OpsTrack dashboard showing summary metrics, recent incidents, and the resolution chart">

</details>

## Stack and architecture

```mermaid
flowchart LR
    Browser["Browser"] -->|HTTPS| Proxy["TLS reverse proxy"]
    Proxy -->|Private HTTP| Express["Express<br/>React UI and REST API"]
    Express -->|Mongoose| Mongo[("MongoDB")]
```

The diagram shows the production topology. Express serves the React application and `/api/v1` on one origin. In development, Vite serves the UI and proxies `/api` to the loopback Express listener. Both workspaces use shared Zod contracts. [Component architecture](docs/ARCHITECTURE.md#components) · [API contract](docs/API_CONTRACT.md)

| Path                                   | Contents                                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `apps/web`                             | React, TypeScript, Vite, React Router, Tailwind CSS, Lucide, and Recharts                 |
| `apps/api`                             | Node.js, Express, Helmet, express-session, Argon2id, Mongoose, and Vitest/Supertest tests |
| `packages/contracts`                   | Zod schemas and shared TypeScript types                                                   |
| `tests/e2e`, `tests/acceptance`        | Playwright regression and standalone acceptance checks                                    |
| `scripts`, `.github/workflows`, `docs` | Operator commands, CI configuration, and project evidence                                 |

### Security and concurrency

Sign-in uses Argon2id and revocable MongoDB-backed sessions with a fixed eight-hour lifetime. Production uses a Secure, HttpOnly, host-only cookie. The API checks the current role, assignment ownership, exact request origin, and session-bound CSRF token where required. Existing incident writes use a strong `ETag` in `If-Match`. One atomic MongoDB write applies the mutation, increments the version, and appends a timeline event. A stale write is rejected without appending an event. Soft-removed records stay in MongoDB and disappear from operational views and metrics. [Authentication flow](docs/ARCHITECTURE.md#authentication-and-authorization) · [Conditional write flow](docs/API_CONTRACT.md#concurrency-and-error-mapping)

## Local setup

Use **Node.js 22.17.1 or newer in 22.x**, **npm 10.9.2 or newer in 10.x**, and **MongoDB 8.0** on `127.0.0.1:27017`. The commands below use Windows PowerShell 5.1 or newer. The Windows browser suite uses installed Microsoft Edge.

From the repository root, install from the lockfile and configure the local API and test environment. The commands preserve any existing `.env` files.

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

| Setting                          | Purpose                                                                                                          |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`, `HOST`, `PORT`       | API runtime and listener. The development template binds to `127.0.0.1:4000`.                                    |
| `APP_ORIGIN`                     | Exact browser origin. Use `http://127.0.0.1:5173` with Vite.                                                     |
| `MONGODB_URI`, `MONGODB_DB_NAME` | MongoDB server and database. Development requires `opstrack_dev`.                                                |
| `SESSION_SECRET`                 | A private, stable 32-byte random value encoded as base64url.                                                     |
| `TRUSTED_PROXY_IP`               | Production only. Use the IP of the directly connected HTTPS proxy.                                               |
| `MONGODB_TEST_URI`               | Database-free loopback URI in the root test configuration. Test fixtures allocate and clean their own databases. |

Local `.env` files are Git-ignored. [API environment template](apps/api/.env.example) · [Test environment template](.env.example)

### Provision accounts

Build the shared contracts once before provisioning accounts in a fresh checkout. The provisioning script imports the compiled workspace package.

Use the operator script against the intended database. Demo mode requires a loopback MongoDB URI and a development or test configuration. It creates `demo.admin@example.test` and `demo.member@example.test` with passwords you enter at masked prompts. Passwords require at least 12 Unicode code points and at most 128 UTF-8 bytes. Provisioning is create-only.

```powershell
npm run build -w @opstrack/contracts
& .\scripts\Provision-OpsTrackUser.ps1 -Demo -Role admin
& .\scripts\Provision-OpsTrackUser.ps1 -Demo -Role member
```

For individually provisioned accounts, omit `-Demo` and supply `-Role`, `-Email`, and `-DisplayName`. Use the masked prompt for the password in every environment.

### Run in development or behind HTTPS

Run `npm run dev` and open `http://127.0.0.1:5173`. The public `/status` page reports API liveness and database readiness. Sign in as the administrator to add a service, then sign in as the member to report, claim, investigate, and resolve an incident. Reopen and resolve it again to see the previous resolution in context.

For production, set the API environment to `NODE_ENV=production` with the exact HTTPS `APP_ORIGIN`, the direct proxy’s `TRUSTED_PROXY_IP`, a stable secret, and a separate deployment database. Keep the Express listener private and configure the proxy to overwrite forwarding headers. Run the production commands from the repository root. [Deployment boundaries](docs/ARCHITECTURE.md#topology-and-repository)

```powershell
npm run build
npm start
```

## Testing and continuous integration

Initialize the shell and start MongoDB as described above. Run the backend and browser commands with their respective environments. If you set `NODE_ENV=test` for Vitest, clear it before the Playwright command so that Vite builds the production web bundle.

```powershell
npm run typecheck
npm run lint
npm run format:check
npm run build
npm test
npm run test:e2e
```

The final local candidate passed **97 Vitest tests**, **55 Playwright tests in Edge**, and **one compiled HTTPS restart smoke**. A separate loopback performance probe used 600 incidents, 12 services, and 202 measured requests. The default incident-list p95 was **25.21 ms** and dashboard p95 was **8.54 ms**, with zero unexpected workload errors. [Consolidated test report](docs/TEST_REPORT.md)

Phase 12A verified the README setup from a fresh checkout and exercised a focused incident workflow in Edge. GitHub Actions runs quality checks, the build, and both test suites on Ubuntu with isolated MongoDB and managed Chromium. [Clean-checkout evidence](docs/ACCEPTANCE_TEST_PLAN.md#phase-12a-clean-checkout-verification) · [Hosted workflow runs](https://github.com/shashank-tech460/OpsTrack/actions/workflows/ci.yml?query=branch%3Amain)

## Code0 experience

Four genuine activities were completed in the Code0 VS Code extension. Regular Codex CLI handled implementation beyond Code0’s contributed contract, independent verification, and corrections.

| Activity                                           | Code0 contribution                                                                                                                                                   | Independent verification                                                                                               |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Architecture planning                              | Proposed the MERN workspace, shared contracts, session controls, and atomic updates.                                                                                 | Checked the design against the agreed lifecycle and runtime constraints.                                               |
| Core API planning and partial contract             | Supplied the service and incident plan and wrote the initial shared service schema and export. The candidate reported two unsuccessful service model write attempts. | Retained and refined the contract and verified catalog uniqueness, stable references, and write races against MongoDB. |
| Read-only frontend workflow review                 | Reviewed pagination, return paths, drafts, ETags, and request recovery.                                                                                              | Implemented and exercised filtered navigation, conditional writes, and explicit recovery in Edge.                      |
| Read-only security and production readiness review | Identified chart containment, removal feedback, draft navigation, and CSP verification gaps.                                                                         | Reproduced three UI issues and verified the fixes with Edge and a compiled HTTPS smoke.                                |

[Detailed Code0 evidence](docs/CODE0_USAGE.md)

## Known limitations and future scope

- OpsTrack serves one team and one API process. Alert ingestion, team isolation, and shared rate-limit storage would require additional work.
- Each incident retains the latest 100 events and one previous resolution. Admin removals have no restore screen.
- Offset pagination can shift as other users update records. Drafts stay in the open form and may be lost on reload or navigation.
- Dashboard trends reflect current resolutions across UTC dates. Reopening or removing a record can change a previous date’s count, and separate reads can observe different committed states.

[Architecture limitations](docs/ARCHITECTURE.md#known-limitations) · [Acceptance limits and remaining gates](docs/TEST_REPORT.md#limitations-and-release-gates)

## Supporting documentation

- [Requirements and workflows](docs/REQUIREMENTS.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA_MODEL.md) · [API contract](docs/API_CONTRACT.md)
- [Test plan](docs/TEST_PLAN.md) · [Acceptance plan](docs/ACCEPTANCE_TEST_PLAN.md) · [Consolidated test report](docs/TEST_REPORT.md)
- [Code0 evidence](docs/CODE0_USAGE.md) · [Progress log](CODEX_PROGRESS.md) · [Assessment checklist](ASSESSMENT_CHECKLIST.md)

## Author

Shashank
