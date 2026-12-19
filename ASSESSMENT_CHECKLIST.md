# OpsTrack assessment checklist

**Deadline:** 22 December 2026 at 1:55 PM IST

Phase 07C verified the incident detail, editing, lifecycle, and removal workflows in a complete suite of 31 passing Edge tests. Sixteen criteria are verified and 12 are pending. Three qualifying Code0 activities are verified. Dashboard analytics, CI, and submission remain open. [Phase 07C results](CODEX_PROGRESS.md#phase-07c--incident-detail-and-lifecycle-management)

| ID | Explicit assessment requirement | Verification criterion | Status |
| --- | --- | --- | --- |
| A01 | Build a small, functional MERN application | Run OpsTrack from a clean checkout and demonstrate a core incident workflow across React, Express on Node.js, and MongoDB. | Pending |
| A02 | Solve a practical real-world problem | The requirements describe the cloud operations use case. An Edge walkthrough reported, claimed, investigated, and resolved a production order gateway incident, then reloaded to verify its persisted resolution and timeline. [Requirements](docs/REQUIREMENTS.md#problem-and-users), [Phase 07C results](CODEX_PROGRESS.md#phase-07c--incident-detail-and-lifecycle-management) | Verified |
| A03 | Define core features | Document the MVP features and acceptance criteria, and confirm the implemented features satisfy those criteria. | Pending |
| A04 | Define user workflows | The requirements document incident and admin workflows. Edge verifies the implemented incident screens. Walk through the complete core workflows, including dashboard review. | Pending |
| A05 | Build a React frontend | Edge verified sign-in, the workspace, service management, incident browsing and reporting, and the full incident lifecycle with ownership and admin removal. [Phase 07C results](CODEX_PROGRESS.md#phase-07c--incident-detail-and-lifecycle-management) | Verified |
| A06 | Build Node.js and Express backend APIs | Verified the implemented health, auth, service, and incident routes, including a compiled API smoke check. Verify the dashboard API when implemented. | Pending |
| A07 | Use MongoDB persistence | Created and resolved an incident, then read the same document, timeline, and ETag from a new API instance and MongoDB connection using the persisted session. [Incident integration tests](apps/api/test/incidents.test.ts) | Verified |
| A08 | Implement appropriate validation | Verified authentication inputs, strict service and incident bodies, ID and query validation, JSON transport limits, and conditional-write headers. [Auth tests](apps/api/test/auth.test.ts), [contract tests](apps/api/test/contracts.test.ts), [incident tests](apps/api/test/incidents.test.ts) | Verified |
| A09 | Implement appropriate error handling | Verified auth, catalog, and incident feedback, including invalid detail responses, stale writes, lost responses, concurrent removal, and session expiry. Verify dashboard feedback when implemented. | Pending |
| A10 | Use a clean, maintainable architecture | Reviewed the feature, layout, shared UI, and API modules. Traced sign-in from shared validation in React through Express to the session stored in MongoDB, and verified reload and logout. [Frontend architecture](docs/ARCHITECTURE.md#frontend-foundation) | Verified |
| A11 | Test major workflows | Edge covers authentication, status, service management, and incident browsing, reporting, and lifecycle. Verify the dashboard workflow when implemented. | Pending |
| A12 | Test API responses | Verified health, auth, service, and incident status codes and response bodies, including DTOs, error fields, pagination, Location and ETag. [API test suites](apps/api/test) | Verified |
| A13 | Test database operations | Verified indexes, unique service names, persistent create/read/update, conditional conflicts and soft-delete retention in generated loopback test namespaces. [Service tests](apps/api/test/services.test.ts), [incident tests](apps/api/test/incidents.test.ts) | Verified |
| A14 | Document known limitations | Review the project documentation and confirm it records known limitations with their user or deployment impact. See [known limitations](docs/ARCHITECTURE.md#known-limitations). | Verified |
| A15 | Genuinely use the Code0 VS Code extension for 3–5 development activities | Three qualifying activities are verified. Activity 03 was a read-only frontend workflow review with independent implementation and test evidence. [Code0 activity records](docs/CODE0_USAGE.md) | Verified |
| A16 | Document Code0 contributions | The records identify the architecture design, the API plan and partial service contract, and the read-only frontend review. [Code0 activity records](docs/CODE0_USAGE.md) | Verified |
| A17 | Document independent Code0 verification | Phase 02B checked the architecture plan. Phase 05B verified the API contribution. Phases 07B and 07C checked frontend recommendations against the API contracts and isolated browser tests. [Code0 activity records](docs/CODE0_USAGE.md) | Verified |
| A18 | Document actual Code0 outcomes | The records distinguish adopted and refined decisions, the reported editor failures, the read-only review, and regular Codex CLI implementation and verification. [Code0 activity records](docs/CODE0_USAGE.md) | Verified |
| A19 | Public GitHub repository | Open the final repository URL without an authenticated session and verify the project files and README are visible. | Pending |
| A20 | README project description | The [README](README.md#opstrack) describes OpsTrack, its operations team users, and the incident tracking problem. | Verified |
| A21 | README features | The README lists provisioned accounts, service management, browsing and reporting, ownership, lifecycle, activity, safe retries, and admin removal. [README features](README.md#current-status) | Verified |
| A22 | README technologies | The [README technology table](README.md#current-status) lists the verified foundation stack. | Verified |
| A23 | README architecture | The [README architecture overview](README.md#current-status) describes the npm workspaces, same-origin web and API, and Mongoose connection to MongoDB. | Verified |
| A24 | README installation | Follow the README's prerequisites and installation instructions in a clean checkout. | Pending |
| A25 | README run instructions | Start the application and run a core workflow using the documented commands and configuration. | Pending |
| A26 | README screenshots or demo | Open the screenshots or demo from the public README and verify that they show the implemented application. | Pending |
| A27 | README Code0 experience | Confirm the README describes the candidate's actual experience and links or summarizes the contributions, verification, and outcomes. | Pending |
| A28 | Candidate understands and can explain the implementation | In a walkthrough, have the candidate trace a request from browser to database, explain validation and error handling, describe key decisions and limitations, and explain how they verified Code0 contributions. | Pending |
