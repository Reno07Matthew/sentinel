# Sentinel architecture

Sentinel is a modular monolith. React and Express have independent packages. One Node.js process runs the API against standalone MongoDB. The health, authentication, users, incidents, dashboard and audit features live in server/src/modules.

## Request flow

1. React mounts App through main.jsx. BrowserRouter manages /login, /dashboard, /incidents, /users, /audit-logs and the public /health route. The authentication context calls GET /api/auth/me on startup. A 401 means signed out. A network or server failure offers a retry. Public health remains accessible during either state.
2. Browser requests use relative /api URLs. In development Vite forwards them from 127.0.0.1:5173 to 127.0.0.1:5000. The browser sees one origin. Only the server has the database URI and signing key.
3. server.js starts Express and connects Mongoose. app.js registers Helmet, the 100 KB JSON parser, CSRF checks, cache controls, feature routers, a JSON 404 and centralized error handling. Importing the app starts no listener.
4. For unsafe methods the API checks the exact configured Origin and requires X-Sentinel: 1. This includes login before a session exists and logout after expiry. The header is public. A cross-origin HTML form cannot set it, and cross-origin JavaScript would need a successful CORS preflight. Keep CORS closed. SameSite is an additional safeguard. Same-origin script injection could still issue requests.
5. Login applies an in-memory IP limit, then validates a strict Zod object. A second limiter reserves an attempt for the trimmed, lowercased email before database lookup or Argon2id verification. Password input is preserved. Mongoose normally excludes passwordHash. Login selects it explicitly for Argon2id verification and uses a dummy hash for unknown addresses. Unknown, inactive and incorrect-password attempts share one 401 message.
6. Success signs a 30-minute HS256 JWT with the user ID as subject, the authenticated role and the session version. The browser receives a host-only HttpOnly SameSite=Strict cookie for path /. Local HTTP uses sentinel. HTTPS uses Secure and the __Host-sentinel name. React keeps only the public user in memory.
7. Authentication verifies the signature, permitted algorithm, expiration, maximum age and subject, then loads the active user from MongoDB. Missing or invalid identity, a stale version or a role mismatch returns 401. Authorization checks that user's current role. GET /api/users returns 403 for an authenticated analyst. React navigation is only a usability aid. Every user response uses an explicit field allowlist.
8. Successful login and logout broadcast a change signal without credentials or identity data. Other tabs check /api/auth/me on notification, focus and return to visibility. A changed session clears the old view and requires review. Every protected mutation carries the rendered user ID in X-Expected-User. A mismatch rejects the request before any write. Only the authenticated database user supplies the actor. IP reservations count pending attempts and client errors, releasing successful requests and 5xx responses.
9. Logout expires the cookie with matching scope. React clears the user after success. A failed logout warns the user so they can retry.

## Data and isolation

The User schema has name, unique normalized email, passwordHash, role (ADMIN or ANALYST), active, sessionVersion, createdAt and updatedAt. The unique index also protects concurrent inserts. The seed script never updates an existing account. See the [setup and verification guide](../README.md).

Development and production retain the local sentinel URI restriction. Vitest or NODE_ENV=test selects a fixed loopback sentinel_test URI and an ephemeral key, ignoring supplied database and signing settings. The integration suite checks the exact target before connecting and cleans up its own random fixtures by ID or unique seed email. The six health tests mock connection state. Other tests cover the real Express login flow, HTTPS cookie options and the login limit.

## Code0 security review and Phase 2 remediation

### SEC-01 · Session invalidation

Previously a cookie could inherit a new role. Codex bound each JWT to the role and sessionVersion at sign-in. Authentication compares both with the active MongoDB user before the role middleware runs. Missing claims, deleted users and inactive users require fresh sign-in. The database still determines authorization.

Mongoose reads accounts missing sessionVersion as version zero. No reseeding, migration or password reset is required. Future security updates must call `changeAccountSecurity(id, changes)` in the users module with role, active or a precomputed Argon2id passwordHash. One MongoDB update sets those fields and increments sessionVersion atomically, including on reactivation. Returning to a previous role cannot revive old cookies. Direct database writes bypass the increment. No account-edit endpoint was added.

### SEC-02 · Account throttling

The original ten-attempt IP limit alone could miss attempts from multiple IPs. Codex added a separate budget of five failures or outstanding requests per normalized email over a fixed 15-minute window starting at the first reservation. Existing and unknown identifiers follow the same logic. Saturated budgets return the same 429 response before lookup. Rejected attempts do not extend the window.

Each request reserves a slot synchronously. Its finally block releases the pending slot, counts authentication failures and clears past failures on success. Internal errors release the slot. Success preserves other pending reservations. Empty entries are removed immediately. Timers remove expired entries even without traffic. Late completions cannot alter a replacement entry.

The process tracks at most 10,000 emails. At capacity, new identifiers receive 429 until space is available. This bounds memory but allows temporary denial of service through saturation or repeated targeting of one address. Windows reset on restart and separate server processes do not share counters.

### SEC-03 · Partial seeding

Comparing only the two supplied passwords missed reuse when one account already existed with a different stored password. Codex added a preflight check of both normalized emails and roles. When one account is missing, the seed script verifies its proposed password against the other account's stored Argon2id hash before creating anything. Matching passwords fail provisioning. Existing credentials are never replaced.

This check covers the configured pair only. It cannot establish whether two existing salted hashes represent the same password without plaintext. Run one seed process at a time. Standalone MongoDB does not make the two inserts or the cross-account check atomic.

## Public health

GET /api/health checks Mongoose readiness and runs a ping with a two-second timeout. Initial connection failures retry every five seconds. The API returns 200 with success true and MongoDB connected, or 503 with success false and MongoDB unavailable. React validates the service names and timestamp, uses a six-second timeout and offers manual retry. Health responses and authentication data use no-store.

## Limits of Phase 2

- There is no refresh token or server-side revocation list. A copied JWT can be replayed after logout until expiry while the account remains active with the same version and role. Security changes invalidate all sessions for that user. Rotating the key invalidates all sessions.
- Already rendered data can remain visible until another request or reload. The API checks permissions on every protected request. Account changes require a database lookup and an available MongoDB instance.
- Rate limits are per process and reset on restart. The Vite proxy can group clients under one IP. Before deployment, configure and verify trusted proxy boundaries for the actual network. Do not blindly trust forwarded IP headers.
- The user list is read-only and unpaginated. The audit actor selector uses this directory.

## Remediation verification

Codex ran 34 passing backend tests against controlled fixtures and the isolated sentinel_test database, built the frontend in 804 ms and ran fresh frontend and backend npm audits. Each audit reported zero known vulnerabilities. The developer subsequently confirmed that Phase 2 was verified and committed. The [development log](ai-development-log.md) records the test scope and results.

## Phase 3 · Incident management

The incidents module adds a Mongoose model, a service for workflow decisions and activity, and an Express router for request validation, visibility and persistence. React mounts the list, reporting form and detail screen below the existing protected layout. The shared API client sends the HttpOnly cookie through the same-origin proxy and supplies the existing CSRF header on POST and PATCH. A 401 expires the client session.

Report creation accepts an optional Idempotency-Key UUID. A partial unique MongoDB index on reportedBy and requestKey excludes existing unkeyed documents. The original normalized payload digest and key are hidden from responses. The first insert wins. On duplicate key, the API checks the reporter and original digest, returning the saved ID for a match or 409 otherwise. The form keeps its key until navigation or reload. If a response is lost after commit, only a retry using that same key is deduplicated. Other writes use the existing incident version. No write needs a post-save user lookup.

### Data model

| Field | Contract |
| --- | --- |
| _id | MongoDB ObjectID. The UI abbreviates it to INC plus the last eight hexadecimal digits. Abbreviations can collide and are never used for API lookup. |
| title, description, affectedAsset | Required trimmed text up to 160, 5000 and 200 characters respectively |
| category | PHISHING, MALWARE, UNAUTHORIZED_ACCESS, DATA_EXPOSURE, SUSPICIOUS_ACTIVITY or OTHER |
| severity | LOW, MEDIUM, HIGH or CRITICAL |
| status | REPORTED initially. Only the status action can advance or reopen it. |
| reportedBy, assignedAnalyst | User references. The authenticated reporter is immutable through the API. Assignment starts null. |
| resolution, resolvedAt | Current remediation text and server timestamp. Both start null. |
| createdAt, updatedAt, version | Mongoose timestamps and a numeric optimistic concurrency version |
| timeline | Embedded actor reference, actor name snapshot, type, timestamp and relevant change detail per event |

Indexes support newest-first ordering by createdAt and _id, with additional compound indexes beginning with status, severity, assignedAnalyst or reportedBy. A bounded, escaped search matches literal text in title, description and affectedAsset. Substring search can scan matching documents. Offset pagination and separate count queries can shift as incidents change.

### Authorization and API

The router authenticates every request. The same visibility condition applies to the detail lookup, timeline, mutations, list and count. For analysts, the authenticated ObjectID must match reportedBy or assignedAnalyst. Search adds an AND condition to this scope. Zod strictly allowlists body and query keys. The client cannot supply an actor, reporter, MongoDB operator or historical record.

| Route relative to /api/incidents | ADMIN | ANALYST |
| --- | --- | --- |
| GET / and GET /:id | All | Visible only |
| GET /:id/timeline | All | Visible only |
| POST / | Report | Report |
| PATCH /:id | Edit report fields | Edit assigned incidents only |
| PATCH /:id/assign | Assign or reassign an active analyst | Forbidden |
| PATCH /:id/status | Advance, close and reopen | Advance assigned incidents up to RESOLVED |

An invisible or missing resource returns 404 before action checks. A forbidden operation on a visible resource returns 403. The existing administrator-only users endpoint supplies assignment choices. The service checks the selected account again at assignment and checks the current assignment at triage. Those checks read a separate user document, so an account could change immediately after validation.

### Lifecycle and atomic history

REPORTED → TRIAGED → INVESTIGATING → CONTAINED → RESOLVED → CLOSED. Each forward step must be adjacent. Triage requires an active analyst. Resolution requires 12–3000 trimmed characters and at least two words containing letters. These checks enforce minimum detail, but a reviewer must judge remediation quality. Closure retains the resolution. An administrator can reopen RESOLVED or CLOSED by supplying a reason containing letters (maximum 1000 characters). Reopening clears current resolution fields, records the reason and moves to INVESTIGATING. The original resolution stays in the timeline. Invalid transitions return 409.

Every PATCH supplies the version last read. The API rejects stale input and Mongoose optimistic concurrency checks the version at save time. This second check covers changes between the initial read and write, including a competing reassignment. A conflict returns 409 and the client offers reload. General edits accept only the five report fields. They cannot bypass assignment or lifecycle rules.

Creation, field changes, severity changes, assignment, reassignment, status transitions, resolution, closure and reopening generate server-owned events. A single save commits the incident and appended events together using [MongoDB single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/). Detail edits record field names rather than copying full descriptions. Severity and status events record before and after values. Resolution text and reopening reasons are visible to everyone who can read that incident.

No route edits or deletes events. History is not tamper-proof forensic storage. Database operators can change documents. History grows with each update, increases the cost of writes and full timeline reads and counts toward the [MongoDB document size limit](https://www.mongodb.com/docs/manual/reference/limits/). An archive or separate audit design would be needed before approaching that limit.

### Development and verification

See the [incident setup, demo and verification guide](../README.md#incident-management) for request fields, configuration and manual steps. The opt-in development demo checks both account emails and roles and inserts only missing fictional samples. Its simulated events use those accounts. Tests do not use the demo script. They authenticate generated users against sentinel_test, scope cleanup to fixture owners, exercise both role boundaries and race two edits against one version.

## Phase 4 · Evidence and investigation notes

The incidents module embeds two Mongoose subdocument arrays. Older incidents read as empty collections without a migration. Each subdocument gets its own ObjectID, an author reference from the authenticated session, a snapshot of the author's name and a creation timestamp. Evidence adds type, title, value and optional description. Notes add content. The model excludes both arrays from normal reads and strips them during incident JSON serialization.

### Request boundaries

| Relative path | GET | POST |
| --- | --- | --- |
| /api/incidents/:id/evidence | Chronological evidence page | Append a validated evidence subdocument and EVIDENCE_ADDED |
| /api/incidents/:id/notes | Chronological note page | Append a validated note subdocument and INVESTIGATION_NOTE_ADDED |

Both routes reuse the incident visibility lookup. Administrators see all records. Analysts can read records for reported or assigned incidents. A hidden or nonexistent incident returns 404 before write checks. Only an administrator or current assignee may add records. A visible reporter without assignment receives 403. Closed incidents permit only an administrator's reopen action. Existing authentication, session-version checks, role checks, CSRF protection and no-store responses apply.

The router accepts only page (1–100) and limit (1–25, default 10) for GET. It selects the requested array and returns a bounded slice and count. POST uses strict Zod objects, so client-supplied author, timestamp, identifiers, operators and extra fields are rejected. The collection name comes from a server-defined route. Neither the general incident PATCH nor any investigation endpoint accepts replacement arrays, edits or deletion.

### Integrity and validation

The submitted version must match the incident version read by the server. The service appends one subdocument and one timeline event. Mongoose optimistic concurrency protects the single document save against intervening edits, reassignment or closure. The timeline contains the event type, actor, timestamp and new record ID only. Evidence values, descriptions, titles and note bodies stay out of events. A stale write fails with 409 and commits neither change.

Node's net.isIP validates IPv4 and IPv6 without zones. Domain validation checks the length and characters of each DNS label and requires a dotted hostname. The URL parser accepts HTTP or HTTPS with a domain or IP host, without credentials. File hashes must contain exactly 32, 40 or 64 hexadecimal digits. Hashes are recorded as supplied indicators. No hash computation, lookup or network request is involved. The React UI renders text, preserves multiline values, and writes to the clipboard only on request.

Titles are capped at 160 characters, descriptions at 1,000, domain names at 253, URL values at 2,048, other text values at 4,000 and notes at 3,000. Limits use JavaScript string length. The API rejects a 101st record in either collection with 409. It never evicts earlier records. See the [request examples and test procedure](../README.md#evidence-and-investigation-notes).

### Trade-offs

Embedding keeps activity and investigation data atomic on standalone MongoDB. Each paged read still loads the requested bounded array before slicing. Every addition changes the incident version, so even independent edits can conflict. The limits bound new investigation data, while the existing lifecycle timeline still grows. There is no archive, automatic redaction, tamper-proof storage or chain-of-custody guarantee. Privileged database access remains outside the API's append-only controls.

The optional development demo creates records for new samples only. It uses the existing configured accounts with fictional data from reserved example domains and documentation address ranges. Repeated runs skip existing incident IDs, including pre-Phase 4 samples.

## Phase 5 · Dashboard and incident audit log

Both read-only features run inside the existing Express application. The same authenticated session, database role checks and no-store response headers apply. There is no duplicate event collection, background worker or new chart dependency.

### Dashboard aggregation

GET /api/dashboard/summary authenticates the caller and rejects query parameters. The first MongoDB stage applies the incident service's visibility predicate. Administrators match all incidents. Analysts match reportedBy or assignedAnalyst using their authenticated ObjectID. The OR predicate counts each matching document once. The pipeline then projects only the ID, title, category, severity, status and creation timestamp.

One $facet stage computes severity, category and status groups, the count of active CRITICAL incidents, daily reports and recent reports from that same restricted input. The service fills missing groups from the incident enums and missing days from the UTC calendar. Active sums REPORTED, TRIAGED, INVESTIGATING and CONTAINED. Completed sums RESOLVED and CLOSED. Total sums active and completed. Only the trend is date-limited.

Reporting covers UTC midnight six days ago through the start of tomorrow, end exclusive. The trend groups by createdAt, so editing or reopening an incident does not move its report date. The recent branch sorts by createdAt and then ObjectID descending and returns at most five. The React dashboard displays numeric labels alongside CSS charts and links back to the incident queue and individual records.

### Global incident activity

GET /api/audit-logs requires authentication and the ADMIN role before parsing filters. Strict Zod validation bounds pagination and validates the event type, actor ObjectID and inclusive UTC dates. The end date becomes an exclusive upper bound at the following midnight. The server converts the actor to a BSON ObjectID before aggregation.

The pipeline projects the incident ID and current title plus only timeline type, actor ID, actor name and timestamp. It unwinds the array with its original index, then matches all filters on each individual event. Unknown event types are omitted until explicitly mapped. The count and paginated results share the same filtered input. Timestamp, incident ObjectID and original array index sort descending to resolve ties consistently.

Embedded events have no separate ObjectID. An eventId combines the full incident ID and zero-based timeline position. This remains stable while entries are append-only. Actor names reflect the snapshot at event creation. Titles reflect the current incident. Fixed summaries come from a server allowlist. Raw timeline detail, remediation, reopening reasons, evidence, notes and authentication data are excluded. Titles and actor names remain visible to administrators and should not contain secrets.

This view is limited to application-recorded incident activity. It has no authentication or infrastructure events, independent retention, tamper detection or forensic guarantees. Direct database changes or timeline reordering can alter the view and its identifiers. Each request processes the source data again. Large timelines and deep offset pages increase work, and new events between requests can shift page boundaries. See the [API and verification guide](../README.md#dashboard-and-audit-log).
