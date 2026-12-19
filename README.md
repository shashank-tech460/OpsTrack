# OpsTrack

OpsTrack is a single-team cloud incident tracker for operations teams. It gives responders a shared place to report a disruption, track ownership and investigation, and review what happened before the incident was closed.

## Current status

The foundation includes a React status page, an Express API with liveness and MongoDB readiness endpoints, shared Zod contracts, and isolated database tests. Account management, incident workflows, and the dashboard are planned. The status page directly exercises the development API proxy and the production same-origin API.

| Layer                   | Stack                                                       |
| ----------------------- | ----------------------------------------------------------- |
| Web                     | React, Vite, TypeScript, Tailwind CSS, React Router, Lucide |
| API                     | Node.js, Express, Mongoose, MongoDB, Helmet                 |
| Contracts and passwords | Zod, Argon2id                                               |
| Verification            | Vitest, Supertest, Playwright, ESLint, Prettier             |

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
    Copy-Item -LiteralPath 'apps/api/.env.example' -Destination 'apps/api/.env'
}
if (-not (Test-Path -LiteralPath '.env')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env'
}
```

## Environment and development

`apps/api/.env` sets the API listener, browser origin, MongoDB URI, and development database `opstrack_dev`. Use `http://127.0.0.1:5173` in development so the browser origin matches the configured value. The root `.env` supplies a separate `MONGODB_TEST_URI` containing only a loopback server and port. Each integration run generates and checks its own `opstrack_test_<random-hex>` database before using it and cleaning it up.

```powershell
npm run dev
```

Open `http://127.0.0.1:5173`. The status page checks `GET /api/v1/health/live` and `GET /api/v1/health/ready`. Express listens on `127.0.0.1:4000` by default.

## Build and verify

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check:password
npm run build
```

For production, supply `NODE_ENV=production`, the public HTTPS `APP_ORIGIN`, the MongoDB connection settings, and an OpsTrack database name distinct from the development and test databases. Run `npm start` after building. Express serves the SPA and API from the same listener, behind HTTPS in deployment.

The optional `npm run test:e2e` smoke check expects a running OpsTrack instance. It uses `E2E_BASE_URL` when set and defaults to the Vite origin. If Microsoft Edge is already installed, set `PLAYWRIGHT_CHANNEL=msedge` for the smoke check. See the [test plan](docs/TEST_PLAN.md) for the future incident workflow suite.

The first qualifying Code0 activity was architecture planning. [Code0 assessment evidence](docs/CODE0_USAGE.md)
