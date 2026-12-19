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

The design outcome is recorded in [requirements](REQUIREMENTS.md), [architecture](ARCHITECTURE.md), [data model](DATA_MODEL.md), [API contract](API_CONTRACT.md), and [test plan](TEST_PLAN.md). Runtime behavior, password-library compatibility, and application tests await implementation. The prompt transcript, screenshots, and tool identities were not supplied.

## Remaining activity slots

### Activity 02 — Pending

Record the task, extension/provider, date when available, contribution, independent verification, actual result, and evidence reference after use.

### Activity 03 — Pending

Record the task, contribution, verification, actual result, and evidence reference after use.

### Activities 04 and 05 — Optional, pending

Use these slots only for qualifying development tasks that actually occur.

**Count:** 1 completed qualifying activity toward the required 3–5.
