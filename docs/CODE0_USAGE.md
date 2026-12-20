# Code0 assessment evidence

## Setup verification

The installed local extension is `frigga.code0@2.3.5`. The candidate reports successful Frigga authentication in VS Code and selection of the Codex provider with `GPT-6.2-Sol`, High reasoning, and the Code-Zero agent. The candidate's successful read-only connectivity check took 5 seconds and reported 9.6k tokens. This check counts as setup evidence.

## Activity 01 — Architecture planning

The candidate reported the completed CodeZero design activity and supplied a summary of its recommendations.

| Field | Candidate-reported information |
| --- | --- |
| Task | Architecture planning for a single-team cloud incident tracker |
| Extension and provider | `frigga.code0@2.3.5`, Codex, `GPT-6.2-Sol`, High reasoning, Code-Zero agent |
| Execution | 1 minute 34 seconds, 18k tokens, 2 tools |
| Playbook | Feature-plan |

### What Code0 contributed

Code0 proposed the single-team MVP and exclusions, an npm workspace with shared Zod contracts, React/Vite/TypeScript, and a same-origin Express/Mongoose API. It recommended separate users, services, incidents, and sessions collections, MongoDB sessions with CSRF controls, member/admin authorization, and Argon2id. It also proposed a versioned atomic incident update and embedded activity model with optimistic concurrency, soft deletion, indexes, REST conventions, dashboard metrics, failure handling, and a layered test strategy.

### Independent review and outcome

The candidate supplied the architecture decisions and lifecycle rules. Phase 02B independently checked the proposal against those rules, the previously verified Node/MongoDB baseline, and the cited security and database references. That review resulted in the following decisions.

| Recommendation | Phase 02B outcome |
| --- | --- |
| Same-origin MERN and shared contracts | Accepted. Scope stays within one team and one API process. Standalone MongoDB supports the selected write model. |
| MongoDB sessions, CSRF and roles | Accepted with a fixed expiration, server-side revocation, an explicit login CSRF guard, per-session mutation tokens, and local account provisioning. |
| Argon2id | Preferred, subject to an actual Windows/Node smoke test. Documented native scrypt fallback if needed. |
| Atomic incident writes and retention | Accepted. Add conditional version checks on every incident mutation, cap the event array at 100, and retain the last previous resolution separately. |
| Soft deletion, catalog, dashboard, and tests | Accepted with an active-record filter, stable service IDs across renames, current-resolution metrics with UTC cutoffs, and a hard guard around test database namespaces. |

The design outcome is recorded in the [requirements](REQUIREMENTS.md), [architecture](ARCHITECTURE.md), [data model](DATA_MODEL.md), [API contract](API_CONTRACT.md), and [test plan](TEST_PLAN.md). Later implementation phases verified runtime behavior, password-library compatibility, and application tests independently of this planning activity. The prompt transcript, screenshots, and tool identities were not supplied. [Implementation and verification history](../CODEX_PROGRESS.md)

## Activity 02 — Core API planning and partial contract work

The candidate supplied the local Code0 plan `opstrack-phase-05a-core-apis.md`. It covered the catalog, incident workflow and environments, atomic conditional writes, isolated tests, and documentation. The starting working tree at `b972a8f` contained Code0's untracked [service contract](../packages/contracts/src/services.ts) and its export in the [shared contract index](../packages/contracts/src/index.ts).

| Code0 attempt | Reported outcome |
| --- | --- |
| Auto mode | Failed to write `apps/api/src/services/model.ts`. |
| Normal mode | Failed to write `apps/api/src/services/model.ts`. |

The service model was absent at the start of recovery. Phase 05B verified that the supplied plan covered the adopted environment values, service uniqueness and stable IDs, startup indexes, version-filtered incident writes, bounded history, and isolated tests. The starting service contract defined ObjectId validation, the trimmed name schema and service DTO, and NFKC/lowercase name-key normalization. At the start of Phase 05B, its Git blob ID was `85b47fa955715d781d3681f5bf251f203746bc99`, matching the Phase 05A record before review. The export remains in the shared contract index.

Regular Codex CLI completed the models, routes, incident contracts, and integration tests in Phase 05A. Phase 05B verified catalog normalization, collision handling, stable references, the incident workflow, and concurrency in isolated MongoDB. The review retained the original service schema structure and normalization and added well-formed Unicode validation to prevent data changes during storage. Regular Codex CLI made that change and the HTTP error corrections. [Phase 05B verification results](../CODEX_PROGRESS.md#phase-05b--independent-backend-verification)

**Outcome: verified as a qualifying planning and partial contract activity.** The plan and source changes support this scope. The Auto and Normal editing failures are candidate-reported and the extension transcript, execution metrics, and cause of those failures are unavailable.

## Activity 03 — Read-only frontend workflow review

The candidate supplied a summary of the Code0 review for Phase 07B. The reported execution took **2 minutes 7 seconds**, with **142k tokens** and **23 tools**. The candidate reported that Code0 modified zero files and ran zero tests. Independent review on 19 December 2026 checked the nine findings against the clean `4dae79d` baseline, the API contracts, and the application routes.

| Code0 finding or recommendation | Independent verification and disposition |
| --- | --- |
| `apiRequest` drops sibling pagination metadata. | Confirmed. The baseline parser unwraps `data`. Added a separate authenticated page reader that validates `{ data, meta }` through the shared schema and retains the ordinary response behavior for existing callers. |
| Login restores exact top-level paths only. | Confirmed. Added the explicitly supported `/incidents/new` destination and kept same-origin and path checks. Preserved the Incidents navigation state on that child route. |
| The Playwright fixture mounts only authentication. | Confirmed. The fixture now uses production route initialization for authentication, services, and incidents. Each test still receives a guarded, isolated MongoDB namespace. |
| Keep request state feature-local and form drafts form-local. | Adopted. The shared read hook owns cancellation per mounted screen. The URL holds applied filters and pagination, and report fields stay in the form. |
| Keep ETag handling in the incident API module. | Adopted for the creation response. The module checks the strong tag against the returned incident ID and version. Conditional writes belong to the later detail workflow. |
| Reuse UI primitives and native controls. | Adopted. Extended the field primitives with native select and textarea support. Service create and rename use a native dialog. |
| Keep filters in the URL. | Adopted. Only supported singleton values reach the API. Filter changes reset the page. Browser history restores the applied filters and page. |
| Avoid automatic retries for unsafe mutations. | Adopted. A report with an unconfirmed result keeps its draft and requires a manual decision after checking the list. A service save with an unconfirmed result prompts a fresh catalog read. |
| Service renames use last-committed behavior. | Confirmed in the documented contract and router. A browser test opened a rename dialog, committed a second name through the API, then saved the original dialog. The final name matched the later write and the incident still resolved the same service ID. |

Regular Codex CLI implemented and tested the workflows. Nine targeted Edge tests passed, then the complete browser suite passed **21 of 21**. Tests exercised the real routers with isolated databases and verified the review findings about pagination, routing, stale reads, and uncertain writes. The supplied summary and candidate-reported metrics are the activity record. [Phase 07B results](../CODEX_PROGRESS.md#phase-07b--service-catalog-incident-browsing-and-reporting)

### Phase 07C adoption and verification

Regular Codex CLI extended the same recommendations to the incident detail and lifecycle UI. The lifecycle and ownership rules came from the finalized API contract and data model.

| Activity 03 recommendation | Phase 07C implementation and evidence |
| --- | --- |
| Keep ETags in the incident API module. | Detail responses validate the strong incident tag. Edits, assignment changes, transitions, and removal send the last server tag verbatim. The stale edit and stale removal tests verify `412`, the original tag, and the refreshed tag on explicit resubmission. |
| Keep request and draft state local and avoid automatic mutation retries. | A stale edit keeps the losing draft, refreshes untouched fields, and shows current server values for edited fields. A lost committed response requires the same review and produces one timeline event. A concurrent removal switches to the unavailable view. |
| Reuse native controls and shared primitives. | The detail screen exposes only the actions supported by the current status, ownership, and signed-in role. Lifecycle and ownership tests verify resolution notes, reopening, terminal controls, and persisted history. Mobile tests verify associated errors and keyboard focus in native dialogs. |
| Preserve safe link destinations and use real routers in the browser fixture. | Valid detail links preserve supported list query parameters and restore after sign-in. The Edge tests use the existing Express routers with separate MongoDB namespaces and a second synthetic member to verify ownership restrictions. |

The implementation and browser verification are part of Phase 07C. The qualifying activity count remains three. [Phase 07C results](../CODEX_PROGRESS.md#phase-07c--incident-detail-and-lifecycle-management)

**Outcome: verified as a qualifying read-only design review.**

## Activity 04 — Read-only frontend and production readiness review

The candidate supplied Code0’s review summary and reported **2 minutes 57 seconds**, **204k tokens**, and **30 tools**. Code0 performed a read-only review with zero file changes and zero test executions. The review reported one Medium defect, two Low defects, one production verification gap, one optional maintainability improvement, and zero Critical or High findings in the inspected paths.

| Code0 finding | Independent verification and disposition |
| --- | --- |
| Medium — The lazy dashboard chart has Suspense without an error boundary. | Confirmed. Blocking the built chart chunk on `b980ae7` removed the dashboard from the rendered view. A chart-only React boundary now provides an accessible fallback and preserves metrics, the exact daily counts table, recent incidents, and navigation. A rejected lazy import is cached for the current document, so the fallback directs users to the table. |
| Low — Incident removal persists a title-bearing notice that can replay. | Confirmed. Baseline Edge history state contained the removed title and the list read the persisted notice on arrival. The corrected flow carries a generic success signal in memory and consumes it upon arrival at the filtered list. Edge verified zero extra history entries, a single notice, absence after reload and history traversal, and continued exclusion of the removed incident. |
| Low — The report form’s explicit Back action discards drafts immediately. | Confirmed. The baseline link left a dirty report without confirmation. The native confirmation keeps all fields and returns focus with Keep editing or Escape, and confirmed discard returns to the original filtered list. Edge also verified immediate exit for pristine or cleared forms, Back protection during submission, and preservation of the uncertain-write resubmission guard. Reload and other navigation paths can still clear the draft. |
| Production verification gap — Test-mode Playwright omits the production CSP. | Confirmed from the fixture and Express settings. Phase 09B exercised the compiled server in production mode through an isolated loopback HTTPS proxy. The first checks found a blocked Zod code-generation probe while the app remained functional. Regular Codex CLI configured the browser to use Zod’s interpreter before schema creation. |
| Optional — The dashboard summary hardcodes the window length. | Confirmed and adopted. The label now uses the existing `dashboardWindowDays` constant. |

Regular Codex CLI reproduced the three defects in Edge on the baseline, implemented the corrections, and added or expanded the browser coverage. The supplied review summary and candidate-reported metrics are the Code0 activity evidence. [Phase 09B verification results](../CODEX_PROGRESS.md#phase-09b--independent-review-verification-and-defect-correction)

The focused Edge run passed **7 of 7**, and the complete Edge regression passed **41 of 41**. The production smoke passed **1 of 1** in Edge 159.0.4402.55 with production CSP and HSTS, normal TLS verification, and the `Secure`, `HttpOnly`, `SameSite=Lax` host-only session cookie. It verified sign-in, authenticated reload and navigation, a nonzero chart bar, exact daily counts, visible keyboard focus, and zero CSP violations. The standard Playwright suite still uses test mode. The TLS proxy represents the documented single-hop deployment on loopback.

**Outcome — independently verified as a qualifying read-only review.** Four qualifying activities are verified toward the required three to five.
