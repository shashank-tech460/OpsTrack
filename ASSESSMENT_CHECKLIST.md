# OpsTrack assessment checklist

**Deadline:** 22 December 2026 at 1:55 PM IST

Phase 04 verified request validation and response contracts for the implemented health and authentication APIs. Continue verifying these criteria as service and incident endpoints land. The incident workflow, broader database tests, and submission gates remain pending.

| ID | Explicit assessment requirement | Verification criterion | Status |
| --- | --- | --- | --- |
| A01 | Build a small, functional MERN application | Run OpsTrack from a clean checkout and demonstrate a core incident workflow across React, Express on Node.js, and MongoDB. | Pending |
| A02 | Solve a practical real-world problem | Describe a cloud operations use case and demonstrate how an operator uses OpsTrack to track an incident from report through resolution. | Pending |
| A03 | Define core features | Document the MVP features and acceptance criteria, and confirm the implemented features satisfy those criteria. | Pending |
| A04 | Define user workflows | Document the actors, steps, and expected outcomes for the core incident workflows, then walk through them in the running application. | Pending |
| A05 | Build a React frontend | Point to the React entry point and demonstrate the core incident workflow in the browser. | Pending |
| A06 | Build Node.js and Express backend APIs | Start the Node.js API and verify the documented Express endpoints return the expected status codes and response bodies. | Pending |
| A07 | Use MongoDB persistence | Write an incident through the app, restart the app, and retrieve the saved incident and any persisted updates from MongoDB. | Pending |
| A08 | Implement appropriate validation | Verified valid and invalid authentication inputs, the documented error responses, and unchanged account/session data after invalid requests. See the [authentication tests](apps/api/test/auth.test.ts). | Verified |
| A09 | Implement appropriate error handling | Exercise invalid, missing-resource, and unexpected errors. Check API status and body and relevant user-facing feedback. | Pending |
| A10 | Use a clean, maintainable architecture | Review the frontend and backend structure for clear boundaries, readable code, and removal of unnecessary duplication. Trace one feature from UI to database. | Pending |
| A11 | Test major workflows | Run tests covering the documented major user workflows and record their results. | Pending |
| A12 | Test API responses | Verified status codes and response bodies for implemented health and auth routes. See the [foundation tests](apps/api/test/app.test.ts) and [authentication tests](apps/api/test/auth.test.ts). | Verified |
| A13 | Test database operations | Run tests against a dedicated test database and verify the create, read, and update behavior used by OpsTrack, including persistence and invalid-write handling. | Pending |
| A14 | Document known limitations | Review the project documentation and confirm it records known limitations with their user or deployment impact. See [known limitations](docs/ARCHITECTURE.md#known-limitations). | Verified |
| A15 | Genuinely use the Code0 VS Code extension for 3–5 development activities | Verify `frigga.code0` in VS Code and link dated evidence of 3–5 distinct development activities performed with it. | Pending |
| A16 | Document Code0 contributions | For each verified activity, record the task, what Code0 contributed, and affected files or artifacts. | Pending |
| A17 | Document independent Code0 verification | Record the manual review, tests, or comparison performed independently for each activity, with evidence and results. | Pending |
| A18 | Document actual Code0 outcomes | Record which suggestions were adopted, revised, or rejected and what actually happened for each activity. | Pending |
| A19 | Public GitHub repository | Open the final repository URL without an authenticated session and verify the project files and README are visible. | Pending |
| A20 | README project description | The [README](README.md#opstrack) describes OpsTrack, its operations team users, and the incident tracking problem. | Verified |
| A21 | README features | Confirm the README lists the implemented core features. | Pending |
| A22 | README technologies | The [README technology table](README.md#current-status) lists the verified foundation stack. | Verified |
| A23 | README architecture | The [README architecture overview](README.md#current-status) describes the npm workspaces, same-origin web and API, and Mongoose connection to MongoDB. | Verified |
| A24 | README installation | Follow the README's prerequisites and installation instructions in a clean checkout. | Pending |
| A25 | README run instructions | Start the application and run a core workflow using the documented commands and configuration. | Pending |
| A26 | README screenshots or demo | Open the screenshots or demo from the public README and verify that they show the implemented application. | Pending |
| A27 | README Code0 experience | Confirm the README describes the candidate's actual experience and links or summarizes the contributions, verification, and outcomes. | Pending |
| A28 | Candidate understands and can explain the implementation | In a walkthrough, have the candidate trace a request from browser to database, explain validation and error handling, describe key decisions and limitations, and explain how they verified Code0 contributions. | Pending |
