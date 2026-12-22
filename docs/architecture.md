# Sentinel architecture

Phase 1 uses one repository with independent client and server packages. One Node.js process runs the modular Express application. The only feature so far is health checking.

## Request flow

1. The browser loads client/index.html. React DOM mounts App through src/main.jsx. App.jsx fetches the relative URL /api/health, and index.css styles the result.
2. During development, vite.config.js forwards /api unchanged from 127.0.0.1:5173 to 127.0.0.1:5000. Only the API needs the MongoDB URI.
3. server/src/server.js starts the listener and initiates the database connection. Importing app.js registers Helmet, the 100 KB JSON parser, routes, a JSON 404 and centralized error handling without starting the development server. This lets Supertest exercise the same app independently.
4. In modules/health, the route maps GET to the controller. The controller chooses the HTTP status and disables caching. The service assembles the application name, backend state, database state and UTC timestamp.
5. config/database.js checks Mongoose connection readiness and sends a ping with a two-second timeout. A connection flag alone could be stale. Initial connection failures retry after five seconds while Express stays available.
6. React distinguishes the following results. Each manual check requests fresh data with a six-second browser timeout.

| Result | Meaning |
| --- | --- |
| 200 | Express responded and the MongoDB ping succeeded |
| 503 | Express responded but MongoDB was disconnected or the ping failed |
| Missing or invalid response | The browser cannot confirm either service |

## Boundaries

config/env.js loads dotenv and validates the port and local database URI with Zod. middleware/errorHandler.js maps body errors to safe JSON and hides internal error details. The tests replace Mongoose with a controlled connection, so a live ping is a separate integration check.

There are no business models or transactions in this phase. Later work will use ADMIN and ANALYST roles, HttpOnly JWT cookies and structured text evidence before file uploads. Those decisions describe future scope only.
