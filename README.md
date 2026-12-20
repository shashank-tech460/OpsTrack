# OpsTrack

OpsTrack is a single-team cloud incident tracker for operations teams. It gives responders a shared place to report a disruption, track ownership and investigation, and review what happened before the incident was closed.

## Current status

OpsTrack includes a responsive React workspace, an Express API for authentication, health, services, incidents, and dashboard analytics, and shared Zod contracts.

- Operators provision accounts locally. Admins create and rename services. Signed-in users can find incidents with title-prefix search, filters, and pagination.
- Reporting opens the saved incident. Responders can edit allowed fields, claim an unassigned incident, release their own assignment, and investigate, resolve, reopen, or close it as its current status permits. Resolution requires notes.
- Incident details show ownership, UTC timestamps, the latest previous resolution, and up to 100 persisted activity events. Admins can release another user's assignment and remove an incident from operational views.
- When another responder changes an incident or a write's result cannot be confirmed, refresh the detail and review the current values before submitting again. Open edit and resolution drafts survive that refresh.
- The dashboard shows active counts by severity, seven UTC dates of current resolutions, mean time from original report to current resolution, and the five most recent visible reports. [Dashboard metric rules](docs/DATA_MODEL.md#dashboard-metric-rules)

| Layer                   | Stack                                                                            |
| ----------------------- | -------------------------------------------------------------------------------- |
| Web                     | React, Vite, TypeScript, Tailwind CSS, React Router, Lucide, Recharts            |
| API                     | Node.js, Express, express-session, express-rate-limit, Mongoose, MongoDB, Helmet |
| Contracts and passwords | Zod, Argon2id                                                                    |
| Verification            | Vitest, Supertest, Playwright, ESLint, Prettier                                  |

The npm workspace contains `apps/web`, `apps/api`, and `packages/contracts`. Vite forwards `/api` to Express in development. Express connects to MongoDB through Mongoose, and both applications import the shared Zod contracts. The production Express process serves both the built frontend and `/api/v1` on one origin. [Architecture](docs/ARCHITECTURE.md)

## Prerequisites and installation

- Node.js 22.17.1 and npm 10.9.2 are the verified versions. See the root package for the supported version range.
- A running MongoDB 8.0 server at `127.0.0.1:27017`.
- Windows PowerShell 5.1 or later for these commands.

Run from the repository root. The initializer sets cache, browser, and temporary paths for the current process and its child tools.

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

## Environment and development

`apps/api/.env` sets the API listener, browser origin, MongoDB URI, development database `opstrack_dev`, and session signing secret. If you already have an API environment file from Phase 03, add a new 32-byte random base64url `SESSION_SECRET` using the generator above. Keep the same secret across restarts to preserve sessions. Use `http://127.0.0.1:5173` in development so the browser origin matches the configured value. The root `.env` supplies a separate `MONGODB_TEST_URI` containing only a loopback server and port. Each integration run generates and checks its own `opstrack_test_<random-hex>` database before using it and cleaning it up.

```powershell
npm run dev
```

Open `http://127.0.0.1:5173` to sign in with a provisioned account. The public system status page at `/status` checks `GET /api/v1/health/live` and `GET /api/v1/health/ready`. Express listens on `127.0.0.1:4000` by default.

## Provision an account

Run the local command from the repository root. The prompt masks the password, which must have at least 12 Unicode characters and no more than 128 UTF-8 bytes.

```powershell
& .\scripts\Provision-OpsTrackUser.ps1 -Role admin -Email 'operator@example.test' -DisplayName 'Ops Operator'
& .\scripts\Provision-OpsTrackUser.ps1 -Demo -Role member
```

Demo mode uses `demo.member@example.test` or `demo.admin@example.test` and accepts only a loopback development or test database. Both modes are create-only. Sign in through the web app with the provisioned email and password. [Authentication API contract](docs/API_CONTRACT.md#endpoint-inventory)

## Build and verify

Run from the repository root after installing dependencies. Initialize the D-drive paths and set the test MongoDB URI for the current PowerShell session. The root `.env` can supply the same setting.

```powershell
& .\scripts\Initialize-OpsTrack.ps1
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27017'
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check:password
npm run build
npm run test:e2e
npm audit --omit=dev
```

For production, supply `NODE_ENV=production`, the public HTTPS `APP_ORIGIN`, `TRUSTED_PROXY_IP` for the directly connected HTTPS proxy, a stable `SESSION_SECRET`, and the MongoDB connection settings for a distinct database. Run `npm start` after building. Keep the Express listener private and configure the proxy to overwrite client-supplied forwarding headers. Express serves the SPA and API from that listener.

`npm run test:e2e` builds the web bundle and runs authentication, status, service catalog, incident, and dashboard checks. On Windows it uses installed Microsoft Edge without downloading a browser. On Linux it defaults to Playwright Chromium, which must be installed first using the command in the test plan. `PLAYWRIGHT_CHANNEL` can select a different installed Chromium channel. Playwright serves the web bundle and API from one loopback origin and cleans up its generated databases. Both regression suites use synthetic accounts and a database-free loopback URI. [Browser test plan](docs/TEST_PLAN.md#browser-workflows--playwright)

## Continuous integration

The GitHub Actions workflow runs on pushes to `main`, pull requests targeting `main`, and manual dispatch. Its Ubuntu job installs with `npm ci` and an npm cache keyed by the lockfile. It runs typechecking, linting, formatting, the production build, and both regression suites against an isolated MongoDB service. The runner installs Playwright Chromium and its system dependencies. Browser failures produce Actions annotations and a screenshot artifact retained for seven days. Hosted execution is pending Phase 12 publication. [CI workflow](.github/workflows/ci.yml), [CI verification plan](docs/TEST_PLAN.md#continuous-integration)

Code0 contributed architecture planning, a core API plan with a partial contract, and a read-only frontend workflow review. [Code0 assessment evidence](docs/CODE0_USAGE.md)
