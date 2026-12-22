# Sentinel

Security Incident Management Platform · Frigga Cloud internship assessment

Phase 1 checks that React can reach Express and that Express can ping the local MongoDB instance. It does not create business data.

## Local setup

Use Node.js 24, npm and a running standalone MongoDB on the same machine. From the project root, install dependencies once. Keep an existing server/.env intact.

```sh
npm --prefix server install
npm --prefix client install
cp -n server/.env.example server/.env
```

The example sets PORT=5000 and MONGODB_URI=mongodb://127.0.0.1:27017/sentinel. Keep the API port aligned with the Vite proxy. Never put secrets in the client.

## Run

From the root, start the API in one terminal if it is not already running.

```sh
npm --prefix server run dev
```

In another terminal, start the UI.

```sh
npm --prefix client run dev
```

Open [System status](http://127.0.0.1:5173/). Both development servers bind to IPv4 loopback. The page checks on load and on Refresh or Try again. The displayed time comes from the API and uses your local time zone.

## Verify

Run these from the root in a regular terminal.

```sh
mongosh mongodb://127.0.0.1:27017/sentinel --quiet --eval 'db.runCommand({ ping: 1 })'
curl -i http://127.0.0.1:5000/api/health
curl -i http://127.0.0.1:5173/api/health
curl -i http://127.0.0.1:5000/api/missing
npm --prefix server test
npm --prefix client run build
```

- A ping should return `{ ok: 1 }`. A ping alone creates no collections.
- Both health URLs should return HTTP 200 with backend running and MongoDB connected. Timestamps can differ. If only the second request fails, check Vite and its proxy target.
- HTTP 503 with backend running means the database check failed. The missing route should return HTTP 404 and a JSON error.
- Six tests exercise the Express app using controlled database states. The production build writes client/dist. The Vite development proxy is not part of that output.
- In a browser, test narrow and wide layouts. Use network throttling to observe loading. With browser networking set offline, refresh using the page button and confirm the database reads Unknown. Restore networking and select Try again. This leaves MongoDB running.

See [Architecture](docs/architecture.md) and the [AI development log](docs/ai-development-log.md).
