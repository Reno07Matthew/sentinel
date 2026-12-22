# Sentinel

Security Incident Management Platform · Frigga Cloud internship assessment

Sentinel supports secure sign-in, role-based access, [incident management](#incident-management), [evidence and investigation notes](#evidence-and-investigation-notes), and [dashboard analytics and incident audit logs](#dashboard-and-audit-log). Administrators can also view users. Anyone can check [system status](http://127.0.0.1:5173/health).

Signed-in navigation moves from the sidebar to the top on smaller screens. Use the moon or sun button to change themes. The only preference saved in local storage is `sentinel-theme` (`light` or `dark`). Authentication stays in the HttpOnly cookie. Keyboard users can press Tab, then Enter on “Skip to content” to bypass navigation.

## Local setup

Use Node.js 24, npm and a running standalone MongoDB on this machine. Run commands from the repository root.

```sh
npm --prefix server ci
npm --prefix client ci
cp -n server/.env.example server/.env
openssl rand -hex 32
```

Save the generated value as `JWT_SECRET` in the ignored `server/.env`. Generate it once per environment. If upgrading from Phase 1, merge the new settings from [server/.env.example](server/.env.example) into the existing file. Never put secrets in client variables, logs or Git.

| Server setting | Local value or requirement |
| --- | --- |
| PORT | 5000, matching the Vite proxy |
| MONGODB_URI | `mongodb://127.0.0.1:27017/sentinel` or the same URI with localhost |
| NODE_ENV | development |
| APP_ORIGIN | `http://127.0.0.1:5173` exactly, without a trailing slash |
| JWT_SECRET | 32 random bytes as 64 hexadecimal characters. Validation rejects malformed keys and keys with fewer than ten distinct hex digits. |

## Create the initial accounts

Supply these four variables in the server environment or temporarily in `server/.env`. Use distinct email addresses and different randomly generated passwords of 15–256 characters. Keep them in a password manager.

| Name and role | Email variable | Password variable |
| --- | --- | --- |
| Administrator (ADMIN) | ADMIN_EMAIL | ADMIN_PASSWORD |
| Analyst (ANALYST) | ANALYST_EMAIL | ANALYST_PASSWORD |

```sh
npm --prefix server run seed
```

The script validates both inputs, waits for the unique index and hashes passwords with Argon2id. It skips matching active accounts without changing credentials and fails on a conflicting role or inactive account. If one account is missing, its password must differ from the other configured account’s stored password. Run only one seed process at a time. A new email creates a new account. Writes are sequential, so rerun with the same addresses after resolving a partial failure. Remove seed variables after use. The API needs only the five runtime settings above.

## Run

Use separate terminals for the API and UI.

```sh
npm --prefix server run dev
```

```sh
npm --prefix client run dev
```

Open [Sentinel](http://127.0.0.1:5173/). Use the exact configured origin. Vite proxies relative `/api` requests to Express. Both listeners use IPv4 loopback.

## API

Successful JSON responses contain `success: true` and `data`. Errors normally contain `success: false` and `error`. Degraded health includes diagnostic data. User data contains only id, name, email, role and active.

| Method and path | Access | Result |
| --- | --- | --- |
| GET /api/health | Public | 200 healthy or 503 degraded |
| POST /api/auth/login | Public, CSRF checked | JSON email and password. 200 sets cookie and returns user, 400 invalid body, 401 generic failure, 429 rate limit |
| GET /api/auth/me | Active session | 200 current user or 401 |
| POST /api/auth/logout | CSRF checked, idempotent | 204 clears cookie even after expiry |
| GET /api/dashboard/summary | Active session | 200 scoped totals, distributions, seven UTC days and up to five recent incidents |
| GET /api/audit-logs | ADMIN | 200 filtered incident activity page, 403 for analysts |
| GET /api/users | ADMIN | 200 user array, 401 unauthenticated, 403 insufficient role |

Both POSTs require the exact `Origin` and `X-Sentinel: 1` headers or return 403. Send JSON, using an empty object for logout. The browser supplies Origin and manages the HttpOnly cookie. Logout with a valid session also requires `X-Expected-User` set to the current user ID. Login counts up to ten client failures or pending requests per IP and five failed or pending attempts per normalized email per 15-minute window. Successful logins and server errors release the IP reservation. Earlier Phase 2 cookies require a fresh sign-in. Existing accounts need no reset or reseeding.

## Verify independently

```sh
npm --prefix server test
npm --prefix client run build
curl -i http://127.0.0.1:5000/api/health
curl -i http://127.0.0.1:5173/api/health
curl -i http://127.0.0.1:5173/api/auth/me
curl -i -X POST http://127.0.0.1:5173/api/auth/logout
```

Tests need local MongoDB and loopback socket access. Vitest uses only `mongodb://127.0.0.1:27017/sentinel_test`, a generated test secret and temporary accounts. No seed or development credentials are required. The build writes `client/dist`. Expect healthy responses on both ports, 401 without a session and 403 for the POST without CSRF headers.

1. Visit /users signed out. Confirm redirection to login. Try a wrong password, then sign in as administrator. Reload the dashboard and open Users.
2. Inspect the login response in browser developer tools. Check HttpOnly, SameSite=Strict and a 30-minute cookie lifetime. Check that neither browser storage area contains a JWT and no response contains passwordHash.
3. Sign out and reload. Sign in as analyst. Visit /users directly and confirm access denied. In the browser console run `await fetch('/api/users').then(r => r.status)` and expect 403 from Express.
4. On /health, try Refresh while offline and confirm Unknown. Restore networking and choose Try again. Check both narrow and wide layouts.
5. After 30 minutes, reload a protected page and confirm sign-in is required again.

For HTTPS deployment, set NODE_ENV=production and APP_ORIGIN to the exact HTTPS origin. Serve the built client with an index.html fallback for React routes and proxy /api to Express on the same origin. Vite's development proxy is absent from the build. Review [architecture and limitations](docs/architecture.md) before deployment.

See also the [AI development log](docs/ai-development-log.md).

## Incident management

Open [Incidents](http://127.0.0.1:5173/incidents) after signing in. Report a title, description, category, severity and affected asset. The API records the reporter and timestamps. The short INC reference is a display aid derived from the last eight ObjectID digits. Share the detail URL for the full identifier.

| Action | ADMIN | ANALYST |
| --- | --- | --- |
| Report | Yes | Yes |
| List, search, read and view activity | All | Reported by or assigned to this account |
| Edit details and advance through resolution | All | Assigned only |
| Assign or reassign | Active analysts only | No |
| Close or reopen | Yes | No |

The workflow is REPORTED → TRIAGED → INVESTIGATING → CONTAINED → RESOLVED → CLOSED. Triage requires an active analyst. To resolve, describe the remediation in at least two words and 12 characters. An administrator may reopen RESOLVED or CLOSED with a reason. The incident returns to INVESTIGATING and previous remediation remains in its timeline.

| Method and route | Input and result |
| --- | --- |
| GET /api/incidents | Optional search, severity, status, category, page (1–10000), limit (1–50, default 10). Returns items, total, page and limit. |
| POST /api/incidents | title, description, affectedAsset, category, severity. Returns 201 with data._id. Optional Idempotency-Key accepts a UUID. |
| GET /api/incidents/:id | Current incident, populated reporter and assignee names and version |
| PATCH /api/incidents/:id | version and changed report fields only |
| PATCH /api/incidents/:id/assign | version and assignedAnalyst as an active analyst's full ObjectID |
| PATCH /api/incidents/:id/status | version, status and, when applicable, resolution or reason |
| GET /api/incidents/:id/timeline | Ordered activity with actor, type, timestamp and change detail |

The report form keeps a random request UUID in memory. If the response is lost, retry the same form unchanged. The same reporter and key return the saved ID, even after later edits. Different validated details with that key return 409. A reload or newly opened form gets a new key, so first check for an existing incident. Clients that omit the key have no retry protection.

Use the numeric version from the most recent read on every PATCH. Include the same Origin and X-Sentinel headers as login for POST and PATCH. Protected writes also require `X-Expected-User` set to the ID from the session that rendered the form. A mismatch or missing value returns 409 with code `SESSION_CHANGED`. Review the current session and reopen the form. PATCH responses return user references as IDs. Read incident details to obtain current display names. Expect 400 for malformed input, 401 for invalid sessions, 403 for forbidden actions on visible records, 404 for hidden or missing records and 409 for invalid transitions or conflicts. Reload after a conflict and reconcile changes before resubmitting.

### Optional fictional demonstration records

With local development mode and the existing active accounts, supply only their email addresses to the demo command. Substitute the real local account emails for these example addresses.

```sh
ADMIN_EMAIL=admin@example.com ANALYST_EMAIL=analyst@example.com npm --prefix server run seed:demo
```

The script creates up to three fictional incidents. Each new sample includes evidence and an investigation note using reserved example domains or documentation IP addresses such as login.example.org and 192.0.2.18. Fixed ObjectIDs make repeat runs skip existing samples, including edited ones. Older samples receive no automatic backfill. It never updates accounts or existing incidents. No passwords are needed. This command is manual and development-only.

### Verify incidents

Run `npm --prefix server test` with local MongoDB available and `npm --prefix client run build`. Tests create and clean up their own records in sentinel_test. The demo command is unnecessary for tests.

1. As administrator, report an incident and confirm an unrelated analyst cannot see it. Assign the analyst and check that it appears in their queue.
2. Search for the asset, filter by severity and check the result count. Open the incident in two tabs. Save a change in one and try to save the stale copy in the other. Expect a conflict.
3. As the assignee, advance each step through resolution. Confirm that assignment and closure controls are unavailable.
4. As administrator, close and reopen with a reason. Verify the earlier remediation and both actors in the timeline.

Embedded history grows with the incident and is not a tamper-proof audit log. See the [architecture notes](docs/architecture.md) for tradeoffs.

## Evidence and investigation notes

Open an incident and use **Overview**, **Evidence**, **Investigation notes** and **Activity timeline**. Each entry has its own ObjectID, author, author name and server-generated timestamp. Evidence includes a type, title, value and optional description. Notes contain plain text. The API provides no edit or delete routes for these records.

Administrators can read all investigations. Analysts can read incidents they reported or are assigned to. Only administrators and the assigned analyst can append records. An unassigned reporter has read access. Closed incidents remain readable but require administrator reopening before any changes.

### API

| Endpoint | Request |
| --- | --- |
| GET /api/incidents/:id/evidence | Optional page and limit |
| POST /api/incidents/:id/evidence | version, type, title, value and optional description |
| GET /api/incidents/:id/notes | Optional page and limit |
| POST /api/incidents/:id/notes | version and content |

Use the full incident ID. GET returns data containing items in insertion order (oldest first), total, page, limit and capacity. Pages start at 1 and go up to 100. The page size defaults to 10 and accepts 1–25. Each incident holds up to 100 evidence records and 100 notes independently.

POST requires the session cookie, configured Origin, X-Sentinel and X-Expected-User headers and current numeric incident version. A successful append returns HTTP 201 with data.record and the updated data.version. For example, the following body adds evidence to an incident at version 3.

```json
{
  "version": 3,
  "type": "IP_ADDRESS",
  "title": "Source address in the gateway log",
  "value": "2001:db8::42",
  "description": "Fictional example"
}
```

The next note could use `{"version":4,"content":"Compared the address with the gateway log."}`. Always read the actual returned version. Invalid fields return 400, missing sessions 401, forbidden actions 403, and hidden or missing incidents 404. A stale version or full collection returns 409. On conflict, reload and review the latest records before resubmitting. At capacity, existing records are retained and new additions are refused.

### Input rules

| Field or type | Validation |
| --- | --- |
| Title / description | Required title up to 160 characters, optional description up to 1,000 |
| IP_ADDRESS | IPv4 or IPv6 without a port, zone identifier or CIDR suffix |
| DOMAIN | Dotted ASCII hostname up to 253 characters, labels up to 63, no leading or trailing hyphens, final label contains a letter |
| URL | Absolute HTTP or HTTPS URL up to 2,048 characters, with a domain or IP host and no embedded credentials, whitespace or backslashes |
| FILE_HASH | Hexadecimal MD5 (32 digits), SHA-1 (40) or SHA-256 (64) |
| LOG_ENTRY / OTHER | Nonblank text up to 4,000 characters. Whitespace is preserved. |
| Note | Nonblank content up to 3,000 characters |

Values are untrusted. Sentinel performs local format checks only. URLs are plain text. **Copy value** copies the original text when the browser permits clipboard access. Review sensitive data before saving or copying it. The application does not redact secrets or verify the authenticity of a submitted value.

### Verify Phase 4

1. Run `npm --prefix server test` and `npm --prefix client run build` from the repository root. The suite uses sentinel_test and needs no demo seed.
2. As administrator, open a non-closed incident. Try invalid IPv4 input, then add an IPv6 address and an example URL. Verify the URL is plain text and Copy value preserves it.
3. As the assigned analyst, add a note. Check the actor and time on each record and confirm the timeline references IDs without copying the contents.
4. Open the same form in two tabs. Save in one, then submit the stale tab. Expect a conflict. Confirm the unassigned reporter can read but cannot add entries.
5. Close the incident as administrator, check read-only access and reopen with a reason. Confirm the previous records remain available.

For storage costs, concurrency and the limits of append-only history, see [Phase 4 architecture](docs/architecture.md#phase-4--evidence-and-investigation-notes).

## Dashboard and audit log

After sign-in, [Dashboard](http://127.0.0.1:5173/dashboard) loads `GET /api/dashboard/summary`. Administrators see the organization. Analysts see the union of incidents they reported and incidents currently assigned to them. An incident matching both conditions counts once. The endpoint accepts no query parameters.

| Response field | Definition |
| --- | --- |
| total | All visible incidents across all dates |
| active | REPORTED, TRIAGED, INVESTIGATING or CONTAINED |
| criticalUnresolved | CRITICAL severity and active |
| completed | RESOLVED plus CLOSED |
| bySeverity, byCategory, byStatus | Current counts for every allowed value, including zero |
| trend | Seven chronological date/count pairs, today and the preceding six calendar days in UTC, based on createdAt |
| recent | The five newest visible reports or fewer when fewer exist |

Choose a severity or status label to open its filtered incident queue. Recent report timestamps use the browser's local time. The trend and audit dates use UTC. The dashboard loads a snapshot each time it opens. Reload for later changes.

### Administrator incident audit

[Audit log](http://127.0.0.1:5173/audit-logs) reads `GET /api/audit-logs` using the authenticated administrator session. An example request is `/api/audit-logs?eventType=CREATED&from=2026-01-01&to=2026-01-31&page=1&limit=10`.

| Optional filter | Accepted value |
| --- | --- |
| eventType | One exact incident event type from the response's eventTypes list |
| actor | Full 24-digit hexadecimal user ObjectID. The selector lists current accounts. |
| from, to | Inclusive UTC calendar dates in YYYY-MM-DD format, together or individually |
| page | 1–10000, default 1 |
| limit | 1–50, default 10 |

The response contains items, total matching events, page, limit and eventTypes. Each item has eventId, incidentId, incidentTitle, eventType, actorId, actorName, timestamp and a fixed summary. Results are newest first. Invalid query fields or ranges return 400. Missing sessions return 401 and analysts receive 403. The page is read-only and covers incident activity only. It does not capture sign-ins, system changes or tamper-proof forensic history.

### Verify Phase 5

Run these commands from the root with the local test database available.

```sh
npm --prefix server test
npm --prefix client run build
npm --prefix server audit
npm --prefix client audit
```

1. As administrator, compare dashboard totals with the incident list. Open a recent report and follow a severity or status link.
2. Open Audit log. Apply an event type, actor and date range. Check the result count, pagination and incident links. Try a range with no matching events.
3. As analyst, verify reports outside your visibility disappear from totals, trend and recent links. Check that /audit-logs denies access and that `await fetch('/api/audit-logs').then(r => r.status)` in the browser console returns 403.
4. Verify both pages at phone and desktop widths. A user with no visible incidents should see zero totals, seven zero days and an empty recent list.
