# AI development log

## Architecture consultation

Code0 proposed a feature-based MERN modular monolith. The developer independently reviewed the proposal and selected JavaScript ES modules, two roles (ADMIN and ANALYST), standalone MongoDB and structured text evidence first. The approved foundation covers local status checks only.

## Backend work by Code0

Code0 created the ignore rules, package manifest, environment example, local configuration, Express app and startup files, MongoDB connection and ping, health module, error handling and six controlled tests. The working backend was preserved during frontend development.

- The editor could not create server/src/config. The developer verified ownership and permissions and ran `mkdir -pv server/src/config`. Code0 then wrote the source. When server/tests could not be created, Code0 placed health.test.js beside the health module.
- Backend installation returned `getaddrinfo EAI_AGAIN registry.npmjs.org` for dotenv. The initial test command could not find Vitest. The local MongoDB ping returned `connect EPERM 127.0.0.1:27017`.

## Independent foundation verification by the developer

The developer reported these results from a regular CachyOS terminal.

- npm installed 149 backend packages. The audit reported zero known vulnerabilities at that time.
- MongoDB was inactive. The developer started the existing systemd service and confirmed a ping returned `{ ok: 1 }`.
- All six backend tests passed.
- Express ran at http://127.0.0.1:5000. GET /api/health returned HTTP 200 with MongoDB connected. Helmet headers were present.

## Frontend and verification by Code0

Code0 inspected the backend and confirmed the server lockfile was present. A separate `npm --prefix server test` run reported six failures with `listen EPERM: operation not permitted 127.0.0.1`. Supertest could not open a socket. A direct curl request to port 5000 returned error 7, could not connect. These results are separate from the developer's successful checks.

The editor could not create client/package.json until Code0 created the directories with `mkdir -p client/src docs`. Code0 wrote and read back the React entry point, status page, styles, HTML, manifest and Vite configuration. Code0 checked the expected 200 and 503 fields against the backend source and documented setup, request flow and verification.

Code0 interrupted its initial `npm --prefix client install` after ten minutes without output (exit 130). At that point, the build failed because Vite was unavailable (exit 127).

## Phase 1 verification before review

The developer reported that frontend installation and the production build subsequently succeeded. All six backend tests passed. Both the direct Express request and the request through the Vite proxy to `/api/health` succeeded, and the status page rendered successfully in the browser.

## Code0 PR Reviewer findings and Codex fixes

- The client ignored `success` and allowed date parsing to coerce non-string timestamps. Codex required HTTP 200, `true` and `connected` together, or HTTP 503, `false` and `unavailable` together. Both require a parseable timestamp string. Invalid responses follow the existing error and retry path.
- The ping test accepted any options object. Codex changed the assertion to require `{ timeoutMS: 2000 }`, matching the existing database ping.
- Connection failures lacked a diagnostic identifier. Codex limited logging to known error names or a fixed fallback to keep credentials, URIs and raw error details out of logs. The five-second retry and local URI restrictions are unchanged.

## Codex verification after the fixes

The sandbox blocked Supertest from listening on loopback (`EPERM`). With loopback access, `npm --prefix server test` passed all six tests. `npm --prefix client run build` succeeded with Vite 7.3.8. Temporary assertions checked 120 mocked health responses and verified safe logging and retry timing for two simulated connection failures.

## Independent verification after the fixes

The developer independently verified the revised application and reported that all six backend tests passed and the frontend production build succeeded in 673 ms. Both the backend and frontend servers were operational, and the developer confirmed live application connectivity.

The live failure and recovery test remains unverified.

## Phase 2 authentication and RBAC

Codex added Argon2id login, 30-minute JWT cookies, CSRF checks, protected routes, administrator-only user listing and repeatable seeding. Before security review, Codex ran 18 passing backend tests and a successful frontend build. A Chromium check with temporary test accounts covered sign-in, restored sessions, role restrictions, logout and simulated health request failure and recovery. These were automated checks by Codex.

## Code0 Security Reviewer findings and Codex remediation

- **SEC-01** · Existing sessions could gain privileges after a promotion. Codex added role and sessionVersion claims, compared both against the active database record and centralized security updates in `changeAccountSecurity`. The update increments the version atomically with role, activation or password hash changes. Legacy accounts default to zero. Old cookies require sign-in again. No credential reset or development account update was needed.
- **SEC-02** · IP-only limits left individual accounts exposed to attempts from several addresses. Codex retained the IP limit and added five failed or pending attempts per normalized email in a fixed 15-minute window. Reservations precede expensive work. Success clears previous failures, timers expire entries and the map holds at most 10,000 identifiers. Existing and unknown addresses follow the same path.
- **SEC-03** · A partial seed could reuse a stored password when the supplied value for the existing account differed. Codex added Argon2id verification against the existing counterpart before creating the missing account. The script preserves existing credentials.

## Automated verification by Codex after remediation

- `npm --prefix server test` passed 34 tests in five files in 3.38 seconds, retaining the original 18 cases with the new session policy. Integration writes used only the loopback sentinel_test database. Coverage includes promotion, demotion, deactivation, reactivation, legacy accounts, password changes, deletion, invalid JWT claims and signing keys, CSRF rejection, throttling and partial seeding.
- The first combined capacity and expiry test exceeded the five-second test timeout while advancing 10,000 fake timers. Codex separated the capacity and expiry checks and reran the suite without increasing the timeout.
- `npm --prefix client run build` succeeded in 804 ms with 41 modules transformed.
- Fresh `npm --prefix server audit` and `npm --prefix client audit` runs each reported zero known vulnerabilities at the time of the checks.

## Remaining limitations and independent verification

The developer later ran the full backend suite, including the security regression tests, on December 23. No browser check was performed immediately after Phase 2 remediation. Existing accounts can sign in with their current passwords. Sessions issued before remediation must sign in again.

Direct writes can bypass the session version increment. Logout clears the browser cookie without revoking copied tokens individually. The in-memory limiter resets on restart, is local to one process and can temporarily block legitimate users under saturation. Seeding checks only the configured pair and assumes sequential provisioning. See [architecture](architecture.md) for details.

## Phase 3 incident regression coverage by Code0 Test Writer

The developer reported 44 passing backend tests before this review. Code0 inspected the incident routes, workflow, persistence and ten existing incident tests. Existing cases already exercised invalid assignments, lifecycle restrictions, analyst closure and reopening denials, and CSRF checks across all incident mutations.

Code0 appended six Supertest cases to `server/src/modules/incidents/incident.test.js`. They check search visibility and totals after reassignment, reporter read-only access after assignment, forged actor rejection without extra events, two resolution cycles with preserved history, reassignment racing triage, and search and pagination boundaries. They reuse the existing generated accounts, fixed `sentinel_test` target and fixture-scoped cleanup. No application logic changed.

Code0 ran `npm --prefix server test`. Vitest discovered 50 tests across six files. Four passed, nine failed on `listen EPERM` and 37 were skipped after `connect EPERM 127.0.0.1:27017` blocked authentication and incident setup. All 16 incident cases were skipped. This run did not establish a business logic defect or verify the new assertions.

The developer’s December 23 run passed the expanded 79-test suite, including the incident regression cases. The 50-test result above describes Code0’s earlier sandbox run.

## Phase 6 — Interface and troubleshooting

Codex updated the responsive navigation, theme controls, dashboard, incident views, audit log, sign-in and system status pages. The developer reported restarting the development server during troubleshooting. The cause remains unconfirmed. The restart alone does not establish an application defect.

## Final Code0 Bug Hunter review — Codex remediation

Code0 confirmed six defects and flagged oversized paste behavior for reproduction. Codex made the following changes.

| Finding | Observed risk and remediation |
|---|---|
| BUG-01 | A shared session cookie could change underneath an open form. Tabs now broadcast a change signal and recheck the session on notification, focus and visibility. A different account or role closes stale forms and requires review. Protected writes check X-Expected-User against the authenticated user before writing. A mismatch returns 409. The server still derives actor identity from authentication. |
| BUG-02 | A user lookup after saving could turn a committed report into an apparent failure. Creation and updates no longer populate users after saving. A partial unique reporter and request UUID index deduplicates concurrent submissions. A digest of the original validated input detects changed content. Existing unkeyed records are excluded. |
| BUG-03 | Page changes and failed list requests unmounted investigation forms. The list now retries independently. Drafts stay in memory across pagination and list retries. |
| BUG-04 | Temporary 5xx responses consumed the IP login budget. These reservations now release on completion. Client failures, pending attempts and the account limiter remain protected. |
| BUG-05 | An out-of-range page looked empty. Shared pagination replaces it with the last valid page, preserving filters and page size. Empty results settle on page one. |
| BUG-06 | Browser URL validation missed ASCII controls. It now rejects the same control range as the API. Server validation remains authoritative. |
| OBS-01 | Codex reproduced truncation in Chromium. Pasting 80 fictional hexadecimal characters into a hash field retained only 64. The corrected field retained all 80, displayed the length violation and sent no evidence request. |

### Codex verification

- The first backend run exposed a broken HTTPS cookie helper call. Codex restored the helper signature and separated logout identity validation. The final `npm --prefix server test` run passed all 79 tests across seven files in 7.27 seconds, including the original 73. Six additional cases cover stale mutations, stale logout, post-save enrichment, concurrent retries, recovery after eleven simulated database failures, and evidence input rejection.
- `npm --prefix client run build` succeeded in 2.22 seconds. Fresh client and server npm audits each reported zero known vulnerabilities. No dependencies changed.
- Headless Chromium used temporary accounts and fixture-scoped cleanup in sentinel_test. Two initial browser assertions used exact text without the rendered evidence badge or audit reference. Codex corrected those selectors. The final run passed cross-tab logout, a cookie switch without notification, focus and visibility revalidation, a dropped creation response followed by a retry with one saved report, and filtered last-page and empty-result checks on both lists.
- Both investigation drafts survived a simulated second-page failure, in-place retry and return to page one. Successful submission cleared the corresponding draft. Chromium blocked URL controls and oversized hashes before any POST. A separate incident workflow rerun passed assignment, evidence, notes, conflict detection, resolution, closure and reopening.

## Final independent developer verification — December 23, 2026

The developer independently ran the following checks on a local CachyOS development machine.

| Command | Result |
| --- | --- |
| `npm --prefix server test` | 79/79 tests passed across 7 test files in 6.07 seconds |
| `npm --prefix client run build` | Vite 7.3.8 production build succeeded in 1.78 seconds with 51 modules transformed |
| `npm --prefix server audit` | 0 known vulnerabilities |
| `npm --prefix client audit` | 0 known vulnerabilities |

### Remaining manual checks and limits

**Unverified** — The developer did not perform a final manual browser pass. Codex’s earlier Chromium checks were automated. The remaining independent checks are listed below.

- Change accounts in one of two tabs and confirm the other requires review. Check that a stale `X-Expected-User` returns 409 without adding an event.
- Retry a report with the same UUID and compare IDs. Change the title and retry with that UUID to check for 409.
- Check both investigation drafts across pages, filter both lists with `page=999` and paste an 80-character fictional hash to confirm rejection.

A lost response can still leave the client unsure whether a write committed. Retry creation unchanged in the same open form. Reloading or navigating away loses the request UUID and unsaved drafts. Check existing records before starting a new report. Other writes retain optimistic concurrency and require a fresh read after an ambiguous response.

## Phase 1 development credential remediation

On December 23, 2026, Codex performed the developer-approved local rotation. Each historical seed email matched one active development account with the expected role. Both historical passwords matched their stored hashes before rotation.

Codex generated a new signing key and two distinct passwords using 32 random bytes each. The signing key and login recovery details are in separate Git-ignored local files with owner-only permissions. The tracked environment template contains a signing key placeholder and blank account fields.

Codex used the existing Argon2id helper and `changeAccountSecurity()` for both accounts. Only the password hashes, session versions and update timestamps changed. All account IDs, roles and other account fields were preserved.

| Codex verification | Observed result |
| --- | --- |
| Signing key rotation | Both valid pre-rotation sessions returned HTTP 401 with the new key before the account updates. |
| Session invalidation | Each session version increased by one. Sessions issued under the new key before the password changes then returned HTTP 401. |
| Login and identity | Both old passwords returned HTTP 401. Both replacement logins and authenticated identity requests returned HTTP 200. A fresh process repeated these checks using the saved configuration. |
| Development data | All five complete incident documents, including evidence, notes and timelines, matched the original bytes after rotation. The same baseline matched after regression testing. |
| Backend regression suite | 79/79 tests passed across 7 files in 6.33 seconds using `sentinel_test`. |
| Frontend production build | Vite 7.3.8 transformed 51 modules and built successfully in 1.64 seconds. |

Phase 1 covered local development credentials. The Git history cleanup followed separately.

## Git history remediation and clean workspace

On December 23, 2026, Codex completed three steps with separate developer approvals.

1. **Local cleanup.** Codex replaced the three exposed values in five historical versions of the environment template. The rewrite preserved all eight commits in order, their messages and authorship, and the final committed tree. Seven commit IDs changed and the original signature on the last commit was lost.
2. **GitHub publication.** Codex updated only `main` with an explicit lease on the verified previous tip. A fresh clone of the published history contained eight commits and 62 tracked files, including five screenshots. The final tree hash matched the original. Git integrity checks passed, all 200 Git objects were free of the three identified values, and redacted Gitleaks scans reported zero findings.
3. **Fresh development workspace.** Codex cloned the sanitized GitHub repository again and verified the branch, upstream and history before transferring the reviewed documentation edits and ignored local configuration. No commits were imported from the original workspace.

### Codex verification in the fresh development clone

| Check | Observed result |
| --- | --- |
| Locked installation | `npm ci` installed 178 backend and 67 frontend packages. Both lockfiles were unchanged. |
| Backend | 79/79 tests across 7 files passed in 6.09 seconds using `sentinel_test`. |
| Frontend | Vite 7.3.8 transformed 51 modules and built successfully in 1.85 seconds. |
| Dependency audits | Backend and frontend npm audits each reported 0 known vulnerabilities. |
| Authentication | Both roles received HTTP 200 from login and `/api/auth/me`. The returned identities and roles matched. |
| Development database | Before and after checks matched for both users and all five complete incident documents, including evidence, notes and timelines. |

These checks cover the published history and fresh clone. Earlier clones and external caches may retain historical data. Independent manual browser verification remains unverified.
