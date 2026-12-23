# Deployment Guide

QueueLess consists of two deployable Node.js services backed by PostgreSQL (and optionally Redis):

| Service | Default port | Command (from repo root) | Notes |
| --- | --- | --- | --- |
| API (`@queueless/api`) | 4000 | `pnpm --filter @queueless/api start` or `node apps/api/dist/main.js` (with env loaded) | Stateless HTTP + Socket.IO; reads `.env` through `dotenv-cli` in the `start` script |
| Web (`@queueless/web`) | 3000 | `pnpm --filter @queueless/web start` (`next start -p 3000`) | Next.js production server |

`docker-compose.yml` in the repository starts local PostgreSQL 17 and Redis 7 for development/reference. Build and run the two app services with your process manager of choice (PM2, systemd, container platform, etc.); there are no app Dockerfiles in this repo.

## 1. Provision infrastructure

- **Node.js** >= 20.9 (tested on Node 26) and **pnpm 11** on the build/run host.
- **PostgreSQL 17** (managed service or self-hosted), reachable over TLS.
- **Redis** (optional but recommended for multi-instance realtime fan-out and cache).
- A TLS-terminating reverse proxy/load balancer in front of the web and API services.

### Database roles and databases

Create an owner role for migrations and a separate least-privilege runtime role for the API (RLS is only effective when the runtime role is not a table owner and cannot bypass RLS):

```sql
CREATE ROLE queueless_owner LOGIN PASSWORD '<strong-password>';
CREATE ROLE queueless_app LOGIN PASSWORD '<strong-password>' NOBYPASSRLS;
CREATE DATABASE queueless OWNER queueless_owner;
```

The initial migration (`packages/database/prisma/sql/rls.sql`) creates RLS policies, grants `SELECT/INSERT/UPDATE/DELETE` on tables and `USAGE/SELECT` on sequences to the role named `queueless_app`. If you choose a different role name, adapt that SQL before running `db:deploy`.

- `DIRECT_URL` (owner role) is used only by Prisma Migrate and scripts.
- `DATABASE_URL` (runtime role, `NOBYPASSRLS`) is used by the API.
- For staging/test environments, repeat for a test database (`TEST_DATABASE_URL` / `TEST_DIRECT_URL`) if you run the API test suite.

## 2. Configure environment

Create `.env` at the repository root from `.env.example` and set production values. Important variables:

| Variable | Production guidance |
| --- | --- |
| `NODE_ENV` | `production` (disables Swagger, dev activate endpoint guards, dev invite tokens) |
| `API_PORT` / `API_URL` | Port the API listens on (default 4000) and its public HTTPS base URL |
| `WEB_APP_URL` | Public HTTPS URL of the web app |
| `CORS_ORIGINS` | Comma-separated allowed browser origins (e.g. `https://app.example.com`); no wildcard with credentials |
| `DATABASE_URL` / `DIRECT_URL` | Runtime `queueless_app` connection / owner connection |
| `JWT_SECRET`, `SESSION_SECRET` | Long random values (>= 32 chars, e.g. `openssl rand -hex 32`); rotate with care |
| `ACCESS_TOKEN_TTL_SECONDS` | Access token lifetime (default 900) |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh session lifetime (default 30) |
| `COOKIE_DOMAIN` / `COOKIE_SECURE` | Set `COOKIE_SECURE=true` over HTTPS; set `COOKIE_DOMAIN` (e.g. `.example.com`) when web and API share a parent domain |
| `REDIS_URL` | Set to enable the Socket.IO Redis adapter and shared cache across instances; leave empty for single-instance in-process mode |
| `PAYMENTS_TEST_MODE` | `false` in production (also forced off when `NODE_ENV=production` by the dev-activate guard) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay credentials; without them checkout reports not configured |
| `EMAIL_*`, `WHATSAPP_*`, `SMS_*`, `NOTIFICATION_LINK_BASE_URL` | Provider credentials for live notifications; unconfigured channels record `SIMULATED` deliveries |
| `OUTBOX_POLL_INTERVAL_MS` | Outbox poll interval (default 750ms) |
| `SEED_DEMO` | `false` in production (never seed demo data) |
| `DISABLE_THROTTLE` | Leave unset/false so rate limiting stays active |

The web app reads build-time public variables from `apps/web/.env.local` (or `.env.production`):

| Variable | Production guidance |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Public API origin without `/api/v1`, e.g. `https://api.example.com` (the web client appends `/api/v1` and uses the same origin for Socket.IO) |
| `NEXT_PUBLIC_APP_URL` | Public web URL, e.g. `https://app.example.com` (used in invite links and share links) |
| `NEXT_PUBLIC_DEMO_MODE` | `false` in production (hides one-click demo login buttons and test-mode billing hints) |

`NEXT_PUBLIC_*` values are inlined at build time: set them **before** running `pnpm --filter @queueless/web build`.

## 3. Install, build and migrate

```bash
pnpm install --frozen-lockfile
pnpm db:deploy          # applies committed migrations using DIRECT_URL
pnpm build              # builds shared/validation/database, then API and web
```

- `pnpm build` runs `prisma generate`, compiles `@queueless/shared`, `@queueless/validation`, `@queueless/database`, builds the NestJS API to `apps/api/dist`, and produces the Next.js production build in `apps/web/.next`.
- Do **not** run `pnpm db:seed` against production.
- To create the first platform admin in production without the seed, set the desired credentials and run the script (it upserts the user by email, marks the email verified and grants platform admin):

```bash
SUPER_ADMIN_EMAIL=you@example.com SUPER_ADMIN_PASSWORD='<strong-password>' SUPER_ADMIN_NAME='Your Name' pnpm create:super-admin
```

The script (`apps/api/src/scripts/create-super-admin.ts`) defaults to `admin@queueless.app` / `SuperAdmin!234` when the variables are omitted, so always provide explicit values outside local development. Once one admin exists, additional admins can be created or promoted by email from the super-admin "Admins" screen.

## 4. Run the services

### Option A: process manager (PM2 example)

```bash
# API (working directory: repo root)
pm2 start apps/api/dist/main.js --name queueless-api --node-args "--enable-source-maps"
# make sure the API process environment includes the variables from .env (dotenv-cli is applied by `pnpm --filter @queueless/api start`)

# Web
pm2 start "pnpm --filter @queueless/web start" --name queueless-web
```

If launching `node apps/api/dist/main.js` directly, export the `.env` variables into the process environment (e.g. `node -r dotenv/config apps/api/dist/main.js` with `DOTENV_CONFIG_PATH=/path/to/.env`, or your platform's secret manager). The `start` script uses `dotenv -e ../../.env -- node dist/main.js`.

### Option B: systemd

Create units that run `pnpm --filter @queueless/api start` and `pnpm --filter @queueless/web start` (or direct node/next binaries) with `WorkingDirectory` at the repository root, a dedicated non-root user, restart-on-failure and environment files.

### Health checks

- API: `GET /api/v1/health` returns HTTP 200 with `{ status: 'ok' | 'degraded', database: 'up' | 'down', ... }`. Alert on `status !== 'ok'` (or `database !== 'up'`), since the endpoint itself stays 200 so proxies can reach it.
- Web: `GET /` (200) or any static route.
- Configure the load balancer to check `/api/v1/health` for the API and `/` for the web app.

### Deploying the web app to Vercel

Only the Next.js web app is a fit for Vercel; the API, PostgreSQL and the outbox worker must run on a long-lived Node host (or container platform).

Two layouts are supported; pick one and keep the Vercel **Root Directory** consistent with it:

- **Root Directory = repository root (default):** the root `vercel.json` sets `framework: "nextjs"`, `installCommand: "pnpm install --frozen-lockfile"`, `buildCommand: "pnpm build:packages && pnpm --filter @queueless/web build"` and `outputDirectory: "apps/web/.next"`. Vercel's framework detector reads the root `package.json`, so `next` is also declared in the root `devDependencies` (same version as `apps/web`); the actual Next.js runtime still resolves from `apps/web`.
- **Root Directory = `apps/web`:** `apps/web/vercel.json` takes over and runs install/build from the repository root (`cd ../..`) with `outputDirectory: ".next"`.

If a build still reports `NEXT_NO_VERSION`, verify the Root Directory setting matches one of these two layouts and that the root `package.json` still contains `next` for the repository-root layout.
- Configure these Project Environment Variables in Vercel (Production and Preview), then redeploy. They are inlined at build time, so changing them requires a new deployment:
  - `NEXT_PUBLIC_API_URL` - public API origin without `/api/v1`, e.g. `https://api.example.com`.
  - `NEXT_PUBLIC_APP_URL` - public web URL, e.g. `https://queueless.vercel.app` or your custom domain.
  - `NEXT_PUBLIC_DEMO_MODE` - `false` in production.
- On the API host, add the Vercel URL to `CORS_ORIGINS` and set `WEB_APP_URL` to it.
- Session cookies (`ql_refresh`, `ql_access`) are `SameSite=Lax`, so when the web app and API are on different sites the browser will not send the refresh cookie on cross-site requests. For full session refresh, serve the web app and API under the same site (for example a custom domain with the API at `api.example.com` and `COOKIE_DOMAIN=.example.com`, or a reverse proxy that keeps `/api/v1` first-party). The access token in `Authorization` still works across origins until it expires.
- Vercel deployment builds only run `pnpm build:packages` and the web build; API integration tests and database migrations are run in your own CI/pipeline.

## 5. Reverse proxy and TLS

- Terminate TLS at the proxy and forward `X-Forwarded-For`/`X-Forwarded-Proto` (the API sets `trust proxy` to 1, so the first proxy hop is trusted).
- **WebSocket upgrade** must be allowed for `/socket.io` and forwarded to the API service (or same origin if you proxy API under the web domain).
- Example Nginx locations:

```nginx
# Web
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}

# API (including Socket.IO upgrades)
location /api/ {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
}
```

(If you proxy the API under a different host/path, set `NEXT_PUBLIC_API_URL` to the externally reachable API origin without `/api/v1`; the web client appends `/api/v1`. The simplest setup is a dedicated API subdomain such as `api.example.com` serving `/api/v1` and `/socket.io`.)

- Set `CORS_ORIGINS` to the exact web origin(s), `WEB_APP_URL` to the public web URL, and `COOKIE_SECURE=true` (plus `COOKIE_DOMAIN` if using a shared parent domain so the `ql_refresh` cookie is sent to the API).

## 6. Scaling and operations

- **API instances:** run multiple instances behind a load balancer; no sticky sessions are required as long as the proxy forwards WebSocket upgrades (Socket.IO can use polling/websocket with the Redis adapter when `REDIS_URL` is set). Without Redis, realtime fan-out is per-instance, so either run a single API instance or accept that polls/refetches reconcile state.
- **Outbox/notification workers:** run inside every API instance. Claims use `FOR UPDATE SKIP LOCKED`, so concurrent instances process distinct events without duplication; failed events retry up to the configured attempts before being parked with `last_error`.
- **PostgreSQL:** use managed backups and PITR if available. When using PgBouncer, keep `DIRECT_URL` on a direct connection (migrations use prepared statements/session settings) and be aware that RLS relies on transaction-local `set_config`, which is compatible with transaction pooling.
- **Monitoring:** watch `/api/v1/health`, API error logs (5xx log with request id and stack), outbox failures (`outbox_events.status = 'FAILED'`), notification delivery failures (`notification_deliveries.status = 'FAILED'`), and Socket.IO connection counts.
- **Backups / upgrades:** take a database backup before `pnpm db:deploy`; migrations are additive and committed in `packages/database/prisma/migrations`.
- **Logs:** Nest logs to stdout/stderr; collect them with your platform. The web server logs to stdout by default.

## 7. Production checklist

- [ ] `NODE_ENV=production`, `SEED_DEMO` unset/false, `PAYMENTS_TEST_MODE=false`.
- [ ] Strong unique `JWT_SECRET` and `SESSION_SECRET`; no default passwords.
- [ ] Runtime database user is `queueless_app` (no superuser, no `BYPASSRLS`), and RLS is enabled by migration.
- [ ] `CORS_ORIGINS` restricted to real web origins; cookies `Secure` and scoped correctly.
- [ ] HTTPS everywhere (web + API), WebSocket upgrade forwarding verified.
- [ ] `NEXT_PUBLIC_DEMO_MODE=false`, `NEXT_PUBLIC_API_URL`/`NEXT_PUBLIC_APP_URL` set before `pnpm build`.
- [ ] Razorpay keys + webhook secret configured and the webhook URL registered in Razorpay (`https://api.example.com/api/v1/billing/webhook/razorpay`).
- [ ] Notification provider credentials configured for the channels you want live; verify delivery log shows `SENT` rather than `SIMULATED`.
- [ ] Redis provisioned if running more than one API instance or if you want cross-instance realtime.
- [ ] Database backups and restore procedure tested.
- [ ] Health checks, log aggregation, and error alerting configured.
- [ ] First platform admin created via `pnpm create:super-admin` and demo accounts removed/not seeded.

## 8. Verifying a deployment

```bash
# API health
curl -s https://api.example.com/api/v1/health

# Run the Playwright suite against a built environment (servers must be running)
# in apps/web:
E2E_BASE_URL=https://app.example.com pnpm exec playwright test
```

For local verification of the production build before shipping:

```bash
pnpm build
pnpm --filter @queueless/api start        # terminal 1
pnpm --filter @queueless/web start        # terminal 2
pnpm test:e2e                             # terminal 3 (reuses the running servers)
```
