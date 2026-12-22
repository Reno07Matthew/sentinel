# Sentinel architecture

Sentinel is a modular monolith. React and Express have independent packages. One Node.js process runs the API against standalone MongoDB. The health, authentication and users features live in server/src/modules.

## Request flow

1. React mounts App through main.jsx. BrowserRouter manages /login, /dashboard, /users and the public /health route. The authentication context calls GET /api/auth/me on startup. A 401 means signed out. A network or server failure offers a retry. Public health remains accessible during either state.
2. Browser requests use relative /api URLs. In development Vite forwards them from 127.0.0.1:5173 to 127.0.0.1:5000. The browser sees one origin. Only the server has the database URI and signing key.
3. server.js starts Express and connects Mongoose. app.js registers Helmet, the 100 KB JSON parser, CSRF checks, cache controls, feature routers, a JSON 404 and centralized error handling. Importing the app starts no listener.
4. For unsafe methods the API checks the exact configured Origin and requires X-Sentinel: 1. This includes login before a session exists and logout after expiry. The header is public. A cross-origin HTML form cannot set it, and cross-origin JavaScript would need a successful CORS preflight. Keep CORS closed. SameSite is an additional safeguard. Same-origin script injection could still issue requests.
5. Login applies an in-memory IP limit, then validates a strict Zod object. A second limiter reserves an attempt for the trimmed, lowercased email before database lookup or Argon2id verification. Password input is preserved. Mongoose normally excludes passwordHash. Login selects it explicitly for Argon2id verification and uses a dummy hash for unknown addresses. Unknown, inactive and incorrect-password attempts share one 401 message.
6. Success signs a 30-minute HS256 JWT with the user ID as subject, the authenticated role and the session version. The browser receives a host-only HttpOnly SameSite=Strict cookie for path /. Local HTTP uses sentinel. HTTPS uses Secure and the __Host-sentinel name. React keeps only the public user in memory.
7. Authentication verifies the signature, permitted algorithm, expiration, maximum age and subject, then loads the active user from MongoDB. Missing or invalid identity, a stale version or a role mismatch returns 401. Authorization checks that user's current role. GET /api/users returns 403 for an authenticated analyst. React navigation is only a usability aid. Every user response uses an explicit field allowlist.
8. Logout expires the cookie with matching scope. React clears the user after success. A failed logout warns the user so they can retry.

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
- The user list is read-only and unpaginated. The dashboard only shows account information. Incident handling, evidence and analytics are outside this phase.

## Remediation verification

Codex ran 34 passing backend tests against controlled fixtures and the isolated sentinel_test database, built the frontend in 804 ms and ran fresh frontend and backend npm audits. Each audit reported zero known vulnerabilities. Independent developer verification of the remediations remains pending. The [development log](ai-development-log.md) records the test scope and results.
