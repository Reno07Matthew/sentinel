# Sentinel

**Security Incident Management Platform**  
Frigga Cloud Software Developer Intern assessment

Sentinel is a MERN application for reporting and coordinating security incidents. It provides role-based access for administrators and analysts, structured evidence and investigation notes, incident activity history, scoped dashboard analytics and an administrator incident audit view.

## The problem

Security teams need a shared place to report suspicious activity, assign ownership and move incidents through a consistent response process. Without a central workflow, reports can be missed, access can be overly broad and important investigation context can be difficult to find. Sentinel demonstrates a small, locally runnable incident workflow with server-enforced permissions and a readable history.

## Features

Sentinel supports administrator and analyst accounts, cookie-based authentication, responsive light and dark themes and a public API and MongoDB health check. Only the theme preference is saved in browser storage.

### Incident management

Report and filter incidents, assign an analyst before triage and track each step from investigation through containment, resolution and closure. The timeline preserves earlier resolutions when an administrator reopens an incident. Optimistic concurrency prevents stale edits from overwriting newer changes.

### Evidence and investigation notes

Administrators and assigned analysts can append typed evidence and investigation notes to open incidents. Each entry records its author and timestamp.

### Dashboard and audit log

Dashboard metrics reflect the incidents each user can see. Administrators can also review activity across all incidents in the audit log.

### Screenshots

Screenshots show representative application screens. The accounts and incident content in them are examples.

| Dashboard | Incident queue |
| --- | --- |
| ![Sentinel dashboard](docs/screenshots/dashboard.png) | ![Incident list](docs/screenshots/incidents.png) |

| Incident detail | Evidence |
| --- | --- |
| ![Incident detail](docs/screenshots/incidents-detail.png) | ![Incident evidence](docs/screenshots/evidence.png) |

| Administrator audit log |
| --- |
| ![Audit log](docs/screenshots/audit-log.png) |

## Technology

| Technology | Purpose |
| --- | --- |
| React 19 and React Router | Single page interface and protected navigation |
| Node.js 24 and Express 5 | Same origin JSON API and modular feature routes |
| MongoDB and Mongoose | User, incident and embedded investigation records |
| Zod | Environment, body and query validation |
| Argon2id and JWT | Password hashes and short lived signed sessions |
| Supertest and Vitest | Backend route and integration tests |
| Vite | Development server, API proxy and production build |

## Architecture

The application is a feature-based modular monolith. Vite proxies browser API calls to Express on the same origin. Express authenticates requests and applies resource scope before MongoDB operations.

```mermaid
flowchart LR
  B["Browser<br/>React and Router"] -->|Same origin /api, cookie and CSRF header| V[Vite dev proxy]
  V --> E[Express API]
  E --> A[Auth and session middleware]
  E --> I[Incidents module]
  E --> D[Dashboard module]
  E --> L[Audit module]
  E --> H[Health module]
  A --> U[(MongoDB)]
  I --> U
  D --> U
  L --> U
  H --> U
```

For deployment, serve the built client with an SPA fallback and proxy `/api` to Express over the same origin. Vite's proxy applies only during development.

## Data model

MongoDB ObjectIDs are canonical record identifiers. The UI's short `INC-` reference is derived from an incident ObjectID and is only a display aid.

- **User** — name, normalized unique email, Argon2id password hash, `ADMIN` or `ANALYST` role, active state, session version and timestamps.
- **Incident** — title, description, category, severity, status, affected asset, reporter and nullable assigned analyst references, current resolution, resolved timestamp, timestamps and optimistic concurrency version.
- **Embedded timeline events** — actor reference/name snapshot, event type, timestamp and safe change details. Incident and event changes save atomically in one document.
- **Embedded evidence** — ObjectID, type, title, value, optional description, author reference/name and timestamp.
- **Embedded investigation notes** — ObjectID, content, author reference/name and timestamp.

Administrators can view all incidents and manage assignments and closure/reopening. Analysts can view incidents they reported or that are assigned to them, and can update assigned incidents. Evidence and notes are append only. Only administrators and assigned analysts may add them. Closed incidents are read only until reopened by an administrator.

## Repository layout

```text
client/
  src/                 React application, shared UI, incident and reporting features
  package.json
  package-lock.json
server/
  src/config/          Environment and MongoDB connection
  src/middleware/      Authentication, CSRF and errors
  src/modules/         Auth, users, incidents, dashboard, audit and health
  package.json
  package-lock.json
docs/
  architecture.md      Detailed architecture and tradeoffs
  ai-development-log.md Code0, Codex and developer activity record
  screenshots/         README screenshots
```

## Prerequisites

- Node.js 24 and npm.
- A local standalone MongoDB instance listening on loopback port 27017.
- Open local ports 5000 and 5173.

Tests are guarded to use only `mongodb://127.0.0.1:27017/sentinel_test`. Development uses `mongodb://127.0.0.1:27017/sentinel`.

## Install and configure

Run from the repository root of a fresh clone:

```sh
npm --prefix server ci
npm --prefix client ci
cp server/.env.example server/.env
openssl rand -hex 32
```

Replace the JWT placeholder in ignored `server/.env` with the output from `openssl rand -hex 32`. Do not commit `.env` files or place secrets in client configuration.

| Variable | Local development value |
| --- | --- |
| `PORT` | `5000` |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/sentinel` |
| `NODE_ENV` | `development` |
| `APP_ORIGIN` | `http://127.0.0.1:5173` exactly |
| `JWT_SECRET` | 64 hex characters from 32 random bytes |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Set only for initial account seeding |
| `ANALYST_EMAIL`, `ANALYST_PASSWORD` | Set only for initial account seeding |

The Zod schema requires an HTTPS origin in production and restricts MongoDB URIs to the local Sentinel database. Test mode selects the isolated test database and generated test secret.

## Seed accounts

Add distinct administrator and analyst emails and unique passwords of 15–256 characters to `server/.env`, then run:

```sh
npm --prefix server run seed
```

The script creates missing accounts and hashes passwords with Argon2id. Existing matching active accounts are left intact. Conflicting roles, inactive accounts or reused configured passwords cause the seed to fail. It never silently resets credentials. Remove the temporary seed variables after use.

## Run

Start the API and frontend in separate terminals:

```sh
npm --prefix server run dev
```

```sh
npm --prefix client run dev
```

Open <http://127.0.0.1:5173>. The API listens on port 5000 and Vite proxies `/api` requests. Sign in with a seeded account.

## Optional fictional demo data

The demo seed is manual and development only. It requires the existing accounts and uses fictional scenarios, reserved example domains and documentation IP addresses. Replace the email arguments with the configured local account addresses:

```sh
ADMIN_EMAIL=admin@example.com ANALYST_EMAIL=analyst@example.com npm --prefix server run seed:demo
```

Repeated execution skips existing sample incident IDs. The script does not modify account credentials or existing incidents. Do not run it in production.

## API

All state changing requests require the configured exact `Origin` and `X-Sentinel: 1` CSRF header. Authenticated mutations also require `X-Expected-User` matching the identity whose view produced the action. A mismatch returns 409 `SESSION_CHANGED`. For request validation and access rules, see [architecture.md](docs/architecture.md).

| Method | Endpoint | Access |
| --- | --- | --- |
| GET | `/api/health` | Public |
| POST | `/api/auth/login` | Public, CSRF checked |
| POST | `/api/auth/logout` | Session, CSRF and expected user |
| GET | `/api/auth/me` | Session |
| GET | `/api/users` | Administrator |
| GET, POST | `/api/incidents` | Authenticated |
| GET, PATCH | `/api/incidents/:id` | Incident visibility and role rules |
| PATCH | `/api/incidents/:id/assign` | Administrator |
| PATCH | `/api/incidents/:id/status` | Role and lifecycle rules |
| GET | `/api/incidents/:id/timeline` | Incident visibility |
| GET, POST | `/api/incidents/:id/evidence` | Incident visibility and append permission |
| GET, POST | `/api/incidents/:id/notes` | Incident visibility and append permission |
| GET | `/api/dashboard/summary` | Session, visibility scoped |
| GET | `/api/audit-logs` | Administrator |

## Security controls and design choices

- Passwords use Argon2id. JWTs are signed with HS256, validated against an explicit algorithm and expire after 30 minutes.
- Tokens are held in HttpOnly, SameSite=Strict cookies, Secure over HTTPS. Authentication tokens are never placed in local or session storage.
- Login uses IP and normalized account throttles. Failed credentials have generic responses.
- CSRF checks apply to login and all state changing requests. Cookies alone are not treated as CSRF protection.
- Backend authorization derives current account role and active state from MongoDB. Incident visibility and audit role checks are enforced by the API.
- Strict Zod schemas, safe query construction and backend evidence validation protect input boundaries. URLs remain plain text and are never fetched by Sentinel.
- Mongoose optimistic concurrency rejects stale incident changes. Evidence, notes and incident events are append only through the API.
- Analytics apply user visibility before aggregating. Audit output uses an allowlist of safe summaries.
- `.gitignore` excludes private environment files, `node_modules`, build output and logs. Both npm lockfiles are tracked for reproducible installation.

## Testing and verification

On **December 23, 2026**, the developer independently ran all four checks on a local CachyOS development machine.

| Check | Command from the repository root | Developer result |
| --- | --- | --- |
| Backend tests | `npm --prefix server test` | **79/79 passed** across 7 test files in 6.07 seconds |
| Frontend production build | `npm --prefix client run build` | Vite 7.3.8 transformed 51 modules and built successfully in 1.78 seconds |
| Backend audit | `npm --prefix server audit` | 0 known vulnerabilities |
| Frontend audit | `npm --prefix client audit` | 0 known vulnerabilities |

The backend tests require local MongoDB and loopback socket access. They create and clean up isolated fixtures in `sentinel_test` and require no development accounts or incidents.

### Codex verification after credential rotation and history cleanup

Codex rotated the development signing key and both account passwords, then verified that the previous passwords and sessions were rejected. After removing the exposed values from Git history, Codex verified a fresh GitHub clone. The rewrite preserved all eight commits in order, the final source tree was identical and Gitleaks reported no findings. The [remediation log](docs/ai-development-log.md#git-history-remediation-and-clean-workspace) describes the checks and their limits.

In the fresh development clone, Codex installed dependencies from both lockfiles with `npm ci`. All 79 backend tests passed in 6.09 seconds. Vite 7.3.8 built 51 modules in 1.85 seconds. Both npm audits reported zero known vulnerabilities. Administrator and analyst logins succeeded, and all development user and incident records were unchanged.

Codex previously automated Chromium checks for administrator and analyst workflows, cross-tab session changes, incident lifecycle, evidence, notes, retries and pagination. **Manual browser checks remain unverified.** The developer did not perform a final browser walkthrough.

## AI development experience

I used Code0 to plan the architecture, build the initial MERN application and review the security and behavior of the working system. I reviewed its recommendations and used Codex to implement fixes and run regression checks. The [AI development log](docs/ai-development-log.md) records each contributor’s work and the developer’s independent verification.

| Code0 activity | Task and contribution | Review and outcome |
| --- | --- | --- |
| Code-Zero — Application architecture planning | Proposed a feature-based MERN modular monolith and phased scope. | The developer reviewed and selected the architecture. The resulting feature modules remain in one Express application. |
| Code-Zero — MERN foundation and MongoDB integration | Built the initial React/Vite and Express/Mongoose foundation, health endpoint, configuration and initial tests. | Developer reported successful health checks and six passing tests at the foundation stage. The application later grew to 79 backend tests. |
| Security Reviewer — Authentication and authorization security review | Reviewed session, cookie, CSRF, RBAC and database access decisions. | Findings were inspected against implementation and addressed through authentication, authorization and regression work. |
| Test Writer — Six incident management regression tests | Added six focused tests for incident visibility, actor safety, lifecycle history, reassignment and concurrency. | Code0’s sandbox blocked database access. All six cases passed in the developer’s final run. |
| Bug Hunter — Final functional defect investigation | Investigated cross tab authentication, incident creation reliability, draft preservation, rate limiting, pagination and evidence validation. | Findings were reproduced or regression tested. Codex implemented fixes, including expected identity checks, idempotent report creation and visible oversized paste rejection. Codex ran all 79 tests successfully. |

## Known limitations and future improvements

- In memory login throttles are per process and reset on restart. Multi instance deployment needs shared rate limit state.
- JWT logout clears the browser cookie but does not revoke a copied JWT server side before expiry.
- Incident history is embedded and not a tamper proof forensic record. Timeline growth and document size need monitoring.
- Investigation records have per incident caps; there is no file upload, external threat intelligence, automated scanning or global authentication audit.
- Dashboard and audit are read snapshots. Deep offset pagination can cost more as data grows.
- Production deployment and physical device testing remain unverified.

See [architecture and tradeoffs](docs/architecture.md) and the [detailed AI development log](docs/ai-development-log.md) for more context.
