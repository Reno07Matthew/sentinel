# Sentinel

Security Incident Management Platform · Frigga Cloud internship assessment

Phase 3 adds [incident management](#incident-management) to the authenticated React and Express application. The dashboard displays the current account. Administrators can view users. Anyone can check [system status](http://127.0.0.1:5173/health).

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
| GET /api/users | ADMIN | 200 user array, 401 unauthenticated, 403 insufficient role |

Both POSTs require the exact `Origin` and `X-Sentinel: 1` headers or return 403. Send JSON, using an empty object for logout. The browser supplies Origin and manages the HttpOnly cookie. Login allows ten unsuccessful attempts per IP and five failed or pending attempts per normalized email per 15-minute window. Earlier Phase 2 cookies require a fresh sign-in. Existing accounts need no reset or reseeding.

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
| POST /api/incidents | title, description, affectedAsset, category, severity. Returns 201 and the new incident. |
| GET /api/incidents/:id | Current incident, populated reporter and assignee names and version |
| PATCH /api/incidents/:id | version and changed report fields only |
| PATCH /api/incidents/:id/assign | version and assignedAnalyst as an active analyst's full ObjectID |
| PATCH /api/incidents/:id/status | version, status and, when applicable, resolution or reason |
| GET /api/incidents/:id/timeline | Ordered activity with actor, type, timestamp and change detail |

Use the numeric version from the most recent read on every PATCH. Include the same Origin and X-Sentinel headers as login for POST and PATCH. Expect 400 for malformed input, 401 for invalid sessions, 403 for forbidden actions on visible records, 404 for hidden or missing records and 409 for invalid transitions or conflicts. Reload after a conflict and reconcile changes before resubmitting.

### Optional fictional demonstration records

With local development mode and the existing active accounts, supply only their email addresses to the demo command. Substitute the real local account emails for these example addresses.

```sh
ADMIN_EMAIL=admin@example.com ANALYST_EMAIL=analyst@example.com npm --prefix server run seed:demo
```

The script creates up to three fictional incidents with reserved domains or documentation IP addresses. Fixed ObjectIDs make repeat runs skip existing samples, including edited ones. It never updates accounts or existing incidents. No passwords are needed. This command is manual and development-only.

### Verify incidents

Run `npm --prefix server test` with local MongoDB available and `npm --prefix client run build`. Tests create and clean up their own records in sentinel_test. The demo command is unnecessary for tests.

1. As administrator, report an incident and confirm an unrelated analyst cannot see it. Assign the analyst and check that it appears in their queue.
2. Search for the asset, filter by severity and check the result count. Open the incident in two tabs. Save a change in one and try to save the stale copy in the other. Expect a conflict.
3. As the assignee, advance each step through resolution. Confirm that assignment and closure controls are unavailable.
4. As administrator, close and reopen with a reason. Verify the earlier remediation and both actors in the timeline.

Embedded history grows with the incident and is not a tamper-proof audit log. See the [architecture notes](docs/architecture.md) for tradeoffs.
