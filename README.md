<div align="center">

<img src="docs/assets/banner.svg" alt="QueueLess - multi-tenant virtual queue management SaaS" width="100%" />

<br/>

[![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)](https://nestjs.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?style=for-the-badge&logo=prisma&logoColor=white)](https://www.prisma.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?style=for-the-badge&logo=socketdotio&logoColor=white)](https://socket.io)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![pnpm](https://img.shields.io/badge/pnpm-11-F69220?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io)
[![Razorpay](https://img.shields.io/badge/Razorpay-Billing-0C2451?style=for-the-badge&logo=razorpay&logoColor=white)](https://razorpay.com)
[![Tests](https://img.shields.io/badge/tests-47_passing-2EA043?style=for-the-badge&logo=vitest&logoColor=white)](#testing)

**Skip the waiting room, not your turn.**

QueueLess is a production-ready, multi-tenant virtual queue management SaaS. Businesses publish a QR join link for each service, customers join from their phone and track their token live, staff run queues from a realtime console, waiting rooms show a TV display, and platform owners manage every workspace from a super-admin console.

Built by **Rishabh** - [GitHub](https://github.com/theonlyRishabh) | [Portfolio](https://rish4bh.is-a.dev) | [rishabhgg2004@gmail.com](mailto:rishabhgg2004@gmail.com)

</div>

---

<div align="center">

<img src="docs/assets/token-flow.svg" alt="Animated token lifecycle: Join, Waiting, Called, Serving, Completed" width="100%" />

<sub>The animated token lifecycle - every transition is a transactional, audited state change in PostgreSQL.</sub>

</div>

---

## Contents

- [Features](#features)
- [How a queue works - end-to-end workflow](#how-a-queue-works---end-to-end-workflow)
- [Architecture](#architecture)
- [Deep dives](#deep-dives)
- [Monorepo layout](#monorepo-layout)
- [Quick start](#quick-start)
- [Demo accounts](#demo-accounts)
- [Scripts](#scripts)
- [Testing](#testing)
- [Environment variables](#environment-variables)
- [Documentation](#documentation)

---

## Features

| Surface | Highlights |
| --- | --- |
| Marketing site | Landing page, pricing driven by live plans, contact form, privacy, terms |
| Auth | Email + password, JWT access token + rotating refresh cookie sessions, email verification, password reset, staff invites, one-click demo sign-in |
| Customer portal | Branch QR landing, join form with consent, live ticket tracking, cancel token, on-device "My tickets" history, help centre |
| Business dashboard | Overview KPIs, live queue console (call next, recall, start, complete, skip, no-show, reinsert, cancel), walk-ins, branches + operating hours, services, counters, staff + RBAC, appointments, customers, TV displays, analytics + CSV export, notification inbox + delivery log, billing, support tickets, organization settings + templates + audit log |
| TV display | Fullscreen display at `/display/:publicDisplayId` with 3 layouts, light/dark themes, announcements, up-next list, optional voice announcements, heartbeat tracking |
| Super admin | Platform KPIs and charts, organizations (suspend/restore/override plan), users, plans, subscriptions, payments, support inbox, audit logs, platform admins, key-value settings |
| Queue engine | Transactional PostgreSQL engine with row-level locking, daily token sequences, idempotent joins, waiting-time estimates, append-only queue events |
| Notifications | Email, WhatsApp and SMS adapters with per-organization event/channel preferences and editable templates; built-in test mode when credentials are absent |
| Billing | Plans (Free / Starter / Professional / Enterprise), Razorpay orders + signature verification + webhooks, test-mode activation for local development |
| Security | Tenant isolation enforced in PostgreSQL with Row-Level Security, least-privilege runtime role, role/permission guards, Zod validation, rate limiting, Helmet, audit trail |

---

## How a queue works - end-to-end workflow

```mermaid
flowchart TB
    subgraph P1["1. Join - customer phone browser"]
        direction LR
        A["Scan branch QR<br/>/join/:qrId"] --> B["Pick a service queue<br/>/q/:publicId"]
        B --> C["Join with name, phone, consent<br/>POST /public/queues/:publicId/join"]
    end

    subgraph P2["2. Run - staff dashboard and TV display"]
        direction LR
        G["Queue console<br/>call next, recall, start, complete,<br/>skip, no-show, reinsert, transfer"]
        H["Walk-in or appointment token"]
        T["TV display<br/>/display/:publicDisplayId"]
    end

    subgraph P3["3. Commit - one PostgreSQL transaction"]
        direction LR
        K["Lock queue row FOR UPDATE<br/>then token row"] --> L["Update queue_tokens<br/>append queue_events<br/>insert outbox_events"]
    end

    subgraph P4["4. Fan out - after commit"]
        direction LR
        N["OutboxProcessor<br/>FOR UPDATE SKIP LOCKED"] --> O["Socket.IO broadcast<br/>queue, ticket, display rooms"]
        N --> P["NotificationsService<br/>preferences + templates"] --> Q["Delivery worker<br/>EMAIL / WHATSAPP / SMS"]
    end

    C --> K
    G --> K
    H --> K
    L --> N
    O --> U["Live ticket, console and TV update"]
    Q --> V["Customer gets Email, WhatsApp or SMS"]
```

1. **Workspace setup** - A business registers, verifies email, creates an organization (guided by `/onboarding`), adds branches with operating hours, services (each creates a live queue), counters and staff with roles.
2. **Publishing** - Every branch gets a QR join link (`/join/:qrId`), every queue a public join page (`/q/:publicId`), every display a public TV screen (`/display/:publicDisplayId`).
3. **Customer joins** - The customer picks a service, enters name + phone and consents to notifications. The join is idempotent (duplicate retries return the same ticket) and runs inside one transaction that locks the queue row, issues a gap-free daily token number like `Q025`, appends `TOKEN_CREATED`, and inserts an outbox event.
4. **Live tracking** - The ticket page shows status, position, people ahead, ETA and the now-serving token. Staff actions are pushed over Socket.IO; the page also polls every 8 seconds so it works even if sockets are unavailable.
5. **Staff runs the console** - Call next prefers the highest-priority waiting token, assigns an active counter and marks it `CALLED`. Staff can recall, start, complete, skip, mark no-show, cancel, reinsert skipped tokens, or transfer a waiting token to another queue (which issues a new token number there).
6. **TV display** - Waiting rooms show the now-serving list, up-next tokens, announcements and queue status with themes and layouts, sending a heartbeat every 30 seconds.
7. **Notifications** - After the transaction commits, the outbox processor broadcasts the new snapshots and asks `NotificationsService` to render the organization's templates and queue `EMAIL`, `WHATSAPP` and `SMS` deliveries. Without provider credentials, deliveries are recorded as `SIMULATED`.
8. **Insight and billing** - Analytics computes KPIs, peak hours and per-service/counter performance (CSV export included). Owners manage plans and payments through Razorpay; platform admins oversee every organization from `/super-admin`.

### Token lifecycle

```mermaid
stateDiagram-v2
    [*] --> WAITING: join, walk-in, appointment or transfer
    WAITING --> CALLED: call next (highest priority first)
    CALLED --> CALLED: recall
    CALLED --> SERVING: start service
    SERVING --> COMPLETED: complete
    WAITING --> SKIPPED: skip
    CALLED --> SKIPPED: skip
    SKIPPED --> WAITING: reinsert at tail or as priority
    CALLED --> NO_SHOW: mark no-show
    WAITING --> CANCELLED: cancel by customer or staff
    CALLED --> CANCELLED: cancel by customer or staff
    WAITING --> EXPIRED: queue closed or expire
    CALLED --> EXPIRED: expire
    SKIPPED --> EXPIRED: expire
    COMPLETED --> [*]
    NO_SHOW --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

Transitions are defined once in `@queueless/shared` (`TOKEN_TRANSITIONS`), reused by the API for validation and by the web console to render only valid actions.

---

## Architecture

```mermaid
flowchart TB
    subgraph Clients["Clients"]
        C1["Customer portal<br/>join, ticket, my tickets, help"]
        C2["Staff and owner dashboard<br/>queue console, analytics, billing"]
        C3["Super admin console<br/>organizations, plans, payments, audit"]
        C4["TV display<br/>/display/:publicDisplayId"]
    end

    subgraph Web["apps/web - Next.js 16 App Router, port 3000"]
        UI["React 19 + TanStack Query<br/>AuthProvider + api() client + socket hooks"]
    end

    subgraph API["apps/api - NestJS 11, port 4000, prefix /api/v1"]
        Guards["Guards: JwtAuth -> Organization -> Permissions / PlatformAdmin"]
        REST["REST controllers + Zod validation<br/>auth, organizations, branches, services, counters, staff,<br/>customers, appointments, displays, queue, analytics,<br/>notifications, billing, support, super-admin, public"]
        QueueEngine["Queue engine<br/>row locks, transitions, snapshots, wait time"]
        Gateway["Socket.IO gateway /socket.io<br/>rooms: org, branch, queue, ticket, display, user"]
        OutboxProc["OutboxProcessor<br/>claims events with SKIP LOCKED"]
        Notifications["NotificationsService<br/>prefs, templates, adapters"]
        Billing["Billing module<br/>Razorpay orders, HMAC verify, webhook, test mode"]
    end

    subgraph Infra["State and external providers"]
        PG[("PostgreSQL 17<br/>source of truth, RLS policies, outbox")]
        Redis[("Redis - optional<br/>Socket.IO adapter + cache")]
        Razorpay["Razorpay REST API"]
        Providers["Email API / WhatsApp Cloud API / SMS gateway<br/>SIMULATED when credentials are absent"]
    end

    Clients --> UI
    UI -->|REST + ql_access cookie| Guards
    UI <-->|WebSocket with auth token| Gateway
    Guards --> REST
    REST --> QueueEngine
    REST --> Billing
    QueueEngine -->|withTenant sets app.current_org_id| PG
    OutboxProc -->|claim outbox_events| PG
    OutboxProc --> Gateway
    OutboxProc --> Notifications
    Notifications -->|notification_deliveries| PG
    Notifications --> Providers
    Billing --> Razorpay
    Billing --> PG
    Gateway --> Redis
    UI -.->|polling fallback| REST
```

PostgreSQL is the single source of truth for queue state and correctness. Realtime delivery is an optimisation: every page also polls (or refetches on focus), and the outbox guarantees that committed events are eventually broadcast and notified even if the process crashes mid-request.

### Packages

| Package | Responsibility |
| --- | --- |
| `@queueless/database` | Prisma schema + generated client, SQL migrations (including RLS policies and grants), typed `PrismaClient` export, seed script |
| `@queueless/shared` | Shared DTOs, role/permission matrix, queue constants and transition table, Socket.IO room/event names, notification templates, formatting and waiting-time helpers |
| `@queueless/validation` | Zod request schemas shared by API pipes and the web client |
| `@queueless/api` | NestJS application: REST controllers, guards, queue engine, outbox worker, Socket.IO gateway, Swagger |
| `@queueless/web` | Next.js application: marketing, auth, onboarding, dashboard, super-admin, customer portal, TV display |

Packages build in dependency order (`shared` -> `validation` -> `database` generate/build). The API imports built outputs; the web app consumes `@queueless/shared` types and helpers.

### Request lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant G as Guards
    participant S as Engine
    participant DB as PostgreSQL
    participant O as Outbox

    B->>G: Request + token + X-Organization-Id
    G->>G: Verify JWT, membership, permission
    G->>S: Zod-validated input
    S->>DB: BEGIN + set_config app.current_org_id
    S->>DB: Lock queue row, pick token with SKIP LOCKED
    S->>DB: Write token, queue_events, outbox_events, COMMIT
    S-->>B: Committed snapshot JSON
    O->>DB: Claim outbox rows with SKIP LOCKED
    O-->>B: Socket.IO queue, ticket, display updates
    O->>DB: Queue deliveries, retry until SENT or SIMULATED
```

1. **Bootstrap** (`apps/api/src/main.ts`) - Helmet, cookie parser, CORS with credentials for configured origins, `trust proxy`, global prefix `api/v1`, Swagger at `/api/docs` outside production. The raw request body is captured for Razorpay webhook signature verification.
2. **Guards** - `JwtAuthGuard` accepts `Authorization: Bearer <token>` or the `ql_access` cookie (`@Public()` routes bypass it). `OrganizationGuard` resolves the tenant from `X-Organization-Id` or the user's default active membership. `PermissionsGuard` enforces `@RequirePermissions(...)` via the role matrix. `PlatformAdminGuard` protects `/super-admin/*`.
3. **Validation** - Controllers use `ZodPipe` (`ZBody`, `ZQuery`, `ZParam`) with schemas from `@queueless/validation`; unknown fields are stripped and failures return 400 `VALIDATION_ERROR` with `details.issues`.
4. **Errors** - Services throw `AppException(code, message, status, details)`; the global exception filter serializes every failure to `{ statusCode, code, message, details?, requestId }`.
5. **Rate limiting** - `@nestjs/throttler` slows auth abuse and provides a global default.
6. **Auditing** - Mutations write `audit_logs` rows with actor, action, entity, IP/user agent and metadata.
7. **Transaction + outbox** - Domain changes commit together with their `queue_events` and `outbox_events`. Sockets broadcast only after commit.

---

## Deep dives

### Queue engine internals

Located in `apps/api/src/queue` (`queue-engine.service.ts`, `queue.service.ts`, `queue-view.service.ts`, `token.service.ts`, `wait-time.service.ts`).

- **Per-queue data model** - `queues` (status `OPEN | PAUSED | CLOSED`, token prefix, public id), `queue_sessions` (one row per queue per service date in the branch timezone; a new session opens automatically on the first action of a new day), `daily_token_counters` (locked sequence row issuing gap-free tokens like `Q001`), `queue_tokens`, append-only `queue_events` (a trigger rejects `UPDATE`/`DELETE`), and `idempotency_keys`.
- **Concurrency** - Queue-level mutations (join, call-next, queue status changes) lock the queue row with `SELECT ... FOR UPDATE`. Choosing waiting tokens uses `FOR UPDATE SKIP LOCKED` so two operators can never receive the same next token. Token-level mutations lock in a fixed order: queue row first, token row second - avoiding deadlocks and serializing competing actions.
- **Atomicity** - Every engine operation is one PostgreSQL transaction: update tokens, append `queue_events`, insert `outbox_events`, bump stats. Socket broadcasts happen only after commit.
- **Call next** - Prefers highest-priority waiting tokens (oldest first within a priority), then FIFO; assigns an active counter when given; marks `CALLED` and records `called_at`.
- **Transfer** - Moves a waiting or called token to another queue in the same organization and issues a new token number in the target queue.
- **Waiting time** - Estimates a min/max range from the queue's recent average service duration, active tokens ahead and available counters. Staff stats (waiting, called, serving, completed today, skipped today, avg wait, avg service) come from the same snapshot query.
- **Expiry** - Closing a queue expires leftover `WAITING`, `CALLED` and `SKIPPED` tokens with events; skipped tokens can be reinserted by staff at the tail or as priority.
- **Snapshots** - `StaffQueueSnapshot` (console state), `PublicTicketView` (customer-safe view with `serverTime`) and `DisplayView` (TV state) are recomputed from committed state and pushed over sockets.

### Realtime (Socket.IO)

- **Gateway** - `apps/api/src/realtime`, default namespace at `/socket.io`. Clients must send the access token in the handshake (`auth.token`); anonymous sockets are disconnected.
- **Rooms** - `user:{userId}` (auto-joined), `org:{orgId}`, `branch:{branchId}`, `queue:{queueId}`, `queue-display:{queueId}`, `ticket:{publicId}`.
- **Subscriptions** - Clients emit `subscribe` with `{ type: 'org' | 'queue' | 'ticket' | 'display', ... }`. The gateway verifies membership, staff permission, ticket access key or display id before joining; `unsubscribe` leaves rooms.
- **Events** - `queue:updated` and `token:*` carry `{ eventId, type, snapshot, tokenNumber }`; `ticket:updated` carries `PublicTicketView`; `display:updated` carries `DisplayView`; `notification:new` feeds staff inboxes. Names and payloads live in `packages/shared/src/events.ts`.
- **Scaling** - With `REDIS_URL`, `@socket.io/redis-adapter` fans events out across API instances; otherwise the in-process adapter is used.
- **Web hooks** - `apps/web/src/lib/socket.ts` exposes `useQueueSocket`, `useTicketSocket`, `useDisplaySocket` and `useUserSocket`. The console falls back to 12s polling when disconnected; ticket pages poll every 8s (stopping on terminal states); TV displays poll every 5s and heartbeat every 30s.

### Outbox and notifications

- Domain mutations enqueue `outbox_events` in the same transaction, so notifications and broadcasts survive crashes.
- `OutboxProcessor` runs in every API instance and polls every `OUTBOX_POLL_INTERVAL_MS` (default 750ms). It claims pending rows with `FOR UPDATE SKIP LOCKED` (`PENDING -> PROCESSING`, up to 5 attempts with retry/backoff/`available_at`), rebuilds committed views, broadcasts sockets and calls `NotificationsService.enqueueTokenEvent`.
- **Preferences** - Each organization maps events (`TOKEN_CREATED`, `TURN_APPROACHING`, `TURN_CALLED`, `QUEUE_PAUSED`, `QUEUE_CLOSED`, `TOKEN_CANCELLED`) to channels (`WHATSAPP`, `SMS`, `EMAIL`) in Settings -> Notifications.
- **Templates** - Per organization + event + channel in `notification_templates`, seeded from defaults in `@queueless/shared/templates`. Placeholders like `{customer_name}`, `{token_number}`, `{business_name}`, `{queue_name}`, `{position}`, `{counter_name}` are rendered before sending.
- **Deliveries** - `notification_deliveries` rows start `PENDING` and are processed in batches with attempt tracking. Adapters send via configured providers or record `SIMULATED` in test mode; failures retry and end as `FAILED` with an error visible in the dashboard delivery log.
- **Turn approaching** - Generated when a waiting token's position/ETA crosses the `APPROACHING_THRESHOLD` from shared constants.
- **Staff inbox** - In-app notifications live in `notifications`, pushed with `notification:new` plus header bell polling.

### Billing

- Public plans (`GET /billing/plans`) power the pricing page and plan picker. Prices are in paise with limits (`maxBranches`, `maxStaff`, `maxCounters`, `maxMonthlyTokens`) and feature lists.
- `GET /billing/subscription` returns the current plan with live usage (branches, staff, counters, tokens this month).
- **Live checkout** - With Razorpay keys and test mode disabled, `POST /billing/checkout` creates a Razorpay order, stores a `PENDING` payment and returns checkout options. The web loads Razorpay Checkout and calls `POST /billing/verify`; the API checks the HMAC signature and activates the subscription.
- **Test mode** - With no keys or `PAYMENTS_TEST_MODE=true`, checkout returns `mode: 'test'` and the dashboard activates the plan through `/billing/dev-activate`, which is rejected in production.
- **Webhooks** - `POST /billing/webhook/razorpay` verifies the signature against the raw body and reconciles payments/subscriptions idempotently.
- **Cancel** - `POST /billing/cancel` sets `cancelAtPeriodEnd`, keeping access until the period ends. Platform admins can override plans/status, with every change audited.

### Security and multi-tenancy

- **Database-enforced isolation** - The runtime role `queueless_app` has `NOBYPASSRLS` and least-privilege grants. Every tenant table carries `organization_id` with RLS policies comparing it to `current_setting('app.current_org_id', true)`, failing closed when unset.
- **Tenant transactions** - `DatabaseService.withTenant(orgId, fn)` opens a Prisma interactive transaction, runs `set_config('app.current_org_id', orgId, true)` and executes the callback. `withSystem(fn)` sets `app.bypass_rls = 'on'` for auth lookups, public flows, outbox and platform operations.
- **Sessions** - Access tokens are short-lived JWTs (default 900s) sent as Bearer header and `ql_access` cookie; refresh tokens are opaque, stored hashed in `sessions`, rotated on every refresh and sent as the `ql_refresh` cookie scoped to `/api/v1/auth`. Logout revokes the session.
- **Verification and invites** - Email verification, password reset and staff invites use single-use hashed tokens with expiry. Non-production responses include `devInviteToken`/links so flows work without an email provider.
- **Defence in depth** - Permission re-checked server-side for every request, Zod validation, rate limiting, Helmet, audited mutations. `apps/api/test/tenant-isolation.spec.ts` proves tenant isolation at the database layer.

### Analytics

`apps/api/src/analytics` computes KPIs and series over a date range and optional branch filter: token totals, served, cancelled, no-show rate, skipped, average wait, average service time, peak-hours histogram, daily breakdown, and per-service / per-counter / per-staff performance. CSV export is available at `/analytics/export?report=daily|tokens`.

---

## Monorepo layout

```
QueueLess/
  apps/
    api/                  NestJS REST + Socket.IO API (prefix /api/v1, Swagger /api/docs)
      src/
        auth/             JWT + cookie sessions, invites, verification, reset
        organizations/    org profile, settings, notification prefs, templates, deliveries, audit logs
        branches/ services/ counters/ staff/ customers/ displays/
        queue/            queue engine, token lifecycle, wait times, snapshots
        public/           QR join, ticket lookup/heartbeat/cancel, contact form
        realtime/         Socket.IO gateway + rooms
        events/           outbox processor (core/outbox.service.ts)
        notifications/    prefs, templates, mailer + WhatsApp/SMS adapters
        analytics/        KPIs, series, CSV export
        billing/          plans, subscriptions, Razorpay, webhook, test mode
        support/          org support tickets + contact inbox
        platform/         super-admin console APIs
        common/ core/     guards, pipes, exception filter, config, database service
    web/                  Next.js 16 App Router web app (port 3000)
      src/
        app/
          (marketing)/    landing, pricing, contact, privacy, terms
          (auth)/         login, register, forgot/reset password, verify-email, invite/[token]
          onboarding/     guided workspace setup
          dashboard/      overview, queues, queue/[id] console, branches, services, counters,
                          staff, appointments, customers, displays, analytics, notifications,
                          billing, support, settings
          super-admin/    overview, organizations, users, plans, subscriptions, payments,
                          support, audit-logs, admins, settings
          join/[qrId]/    branch landing from QR
          q/[publicId]/   join form
          ticket/[ticketId]/ live ticket tracking
          my-tickets/     on-device ticket history
          help/           customer FAQ + contact form
          display/[publicDisplayId]/ fullscreen TV display
        components/       UI primitives, marketing/dashboard/customer shells, walk-in modal
        lib/              api client, auth context, socket hooks, formatting, ticket storage
      e2e/                Playwright specs (marketing, owner dashboard, customer portal, super admin)
  packages/
    database/             Prisma schema, migrations, RLS SQL, seed script
    shared/               types, constants, permissions, events, templates, wait-time helpers
    validation/           Zod schemas shared by API and web
  docs/
    assets/               animated README banner + token lifecycle SVG
    architecture.md       request lifecycle, multi-tenancy, queue engine, realtime, outbox, billing
    database-schema.md    domains, tables, enums, constraints, RLS, migrations, seed
    api-documentation.md  conventions, auth, error format, endpoint reference, Socket.IO events
    deployment.md         build, migrations, production config, hardening checklist
    integrations.md       Razorpay, email/WhatsApp/SMS providers, Redis, reserved integrations
  docker-compose.yml      Optional local PostgreSQL + Redis
  .env.example            Every environment variable used by the codebase
```

---

## Quick start

### Prerequisites

- Node.js >= 20.9 (tested on Node 26)
- pnpm 11 (`corepack enable` or `npm i -g pnpm@11`)
- PostgreSQL 17 running locally (service or `docker compose up -d postgres`)
- Optional: Redis (not required; in-process socket adapter and cache are used when `REDIS_URL` is empty)

### 1. Configure environment

```powershell
Copy-Item .env.example .env
```

The defaults in `.env.example` match the local database below. Set at least strong `JWT_SECRET` and `SESSION_SECRET` for anything beyond local development.

### 2. Create the database roles and databases

The API connects as the least-privilege role `queueless_app` (subject to RLS). Migrations and the seed connect as the owner role `queueless`.

Run as a PostgreSQL superuser (for example via `psql -U postgres`):

```sql
CREATE ROLE queueless LOGIN PASSWORD 'queueless_dev_password';
CREATE ROLE queueless_app LOGIN PASSWORD 'queueless_app_password' NOBYPASSRLS;
CREATE DATABASE queueless_dev OWNER queueless;
CREATE DATABASE queueless_test OWNER queueless;
```

The initial migration installs RLS policies and grants for `queueless_app` automatically.

### 3. Migrate and seed

```powershell
pnpm install
pnpm db:deploy
pnpm db:seed
```

### 4. Run

```powershell
# terminal 1 - API on http://localhost:4000
pnpm dev:api

# terminal 2 - web on http://localhost:3000
pnpm dev:web
```

Or run production builds:

```powershell
pnpm build
pnpm --filter @queueless/api start
pnpm --filter @queueless/web start
```

### 5. Open the app

| Page | URL |
| --- | --- |
| Marketing site | http://localhost:3000 |
| Login (with one-click demo buttons) | http://localhost:3000/login |
| Owner dashboard | http://localhost:3000/dashboard |
| Super admin console | http://localhost:3000/super-admin |
| Public join page (demo) | http://localhost:3000/join/citycare-sonipat |
| Customer ticket history | http://localhost:3000/my-tickets |
| TV display (demo) | http://localhost:3000/display/citycare-sonipat-display |
| Swagger docs (non-production) | http://localhost:4000/api/docs |
| API health | http://localhost:4000/api/v1/health |

---

## Demo accounts

Seeded by `pnpm db:seed` (development only, controlled by `SEED_DEMO=true`). Passwords: `SuperAdmin!234` for the platform admin, `DemoPass!234` for every business user.

| Role | Email | Password |
| --- | --- | --- |
| Super admin | `admin@queueless.app` | `SuperAdmin!234` |
| City Care Clinic owner | `owner@citycare.dev` | `DemoPass!234` |
| City Care branch manager | `manager@citycare.dev` | `DemoPass!234` |
| City Care receptionist | `reception@citycare.dev` | `DemoPass!234` |
| City Care doctor | `doctor@citycare.dev` | `DemoPass!234` |
| City Care dentist | `dentist@citycare.dev` | `DemoPass!234` |
| Style Studio Salon owner | `owner@stylestudio.dev` | `DemoPass!234` |
| Style Studio receptionist | `reception@stylestudio.dev` | `DemoPass!234` |
| Advanced Diagnostics owner (fresh workspace) | `owner@advanceddiagnostics.dev` | `DemoPass!234` |

The seed creates three organizations (City Care Clinic with two branches, five queues, three counters, a TV display and historical tokens; Style Studio Salon with one branch and two queues; Advanced Diagnostics as a new workspace), plans, a platform admin, sample support tickets, a contact enquiry and platform settings.

---

## Scripts

Run from the repository root:

| Script | What it does |
| --- | --- |
| `pnpm build:packages` | Build shared, validation and database packages (runs `prisma generate`) |
| `pnpm build` | Build packages, API and web for production |
| `pnpm dev:api` | Start the API in watch mode (`http://localhost:4000`) |
| `pnpm dev:web` | Start the Next.js dev server (`http://localhost:3000`) |
| `pnpm db:migrate` | Create/apply a migration in development |
| `pnpm db:deploy` | Apply committed migrations (uses `DIRECT_URL`) |
| `pnpm db:seed` | Wipe demo data and re-seed |
| `pnpm db:reset` | Reset the dev database and re-run migrations |
| `pnpm db:studio` | Open Prisma Studio |
| `pnpm create:super-admin` | Create or promote a platform admin (`SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, `SUPER_ADMIN_NAME`; set strong values outside local dev) |
| `pnpm typecheck` | Typecheck every package and app |
| `pnpm test` | Unit tests for shared + validation packages and the API test suite |
| `pnpm test:api` | API integration tests (Vitest + Supertest against `queueless_test`) |
| `pnpm test:e2e` | Playwright end-to-end tests against the running web + API |

---

## Testing

### API tests

```powershell
pnpm test:api
```

Runs 37 integration tests across `auth`, `queue`, `tenant-isolation` and `billing-platform` against the separate `queueless_test` database (`TEST_DATABASE_URL` / `TEST_DIRECT_URL`). The suite applies migrations automatically via `global-setup.ts`, then exercises the real NestJS app and PostgreSQL - including RLS and concurrency behaviour.

### End-to-end tests

Playwright specs live in `apps/web/e2e` (10 tests):

- marketing site, pricing, contact form and creator links (`marketing.spec.ts`)
- owner login, live queue console with a walk-in token, notifications/billing/support/settings, every dashboard section, super-admin guard (`owner-dashboard.spec.ts`)
- customer join, ticket tracking, cancel, My tickets, TV display and help (`customer-portal.spec.ts`)
- super admin login, every console section, organization detail modal, demo quick sign-in (`super-admin.spec.ts`)

```powershell
# one-time browser download for the pinned Playwright version
pnpm --filter @queueless/web exec playwright install chromium

# with PostgreSQL seeded and .env configured:
pnpm test:e2e
```

`apps/web/playwright.config.ts` reuses running servers on ports 3000/4000 when present, otherwise starts `pnpm --filter @queueless/api start` and `pnpm --filter @queueless/web start` (run `pnpm build` first so the production builds exist). Tests are stateful against the demo data but clean up the tokens and tickets they create. The contact form test records one enquiry per run.

---

## Environment variables

`.env.example` documents every variable. The most important groups:

- **Runtime** - `API_PORT`, `API_URL`, `WEB_APP_URL`, `CORS_ORIGINS`
- **Database** - `DATABASE_URL` (runtime, RLS), `DIRECT_URL` (migrations/seed), `TEST_DATABASE_URL`, `TEST_DIRECT_URL`
- **Auth** - `JWT_SECRET`, `SESSION_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS`, `COOKIE_DOMAIN`, `COOKIE_SECURE`
- **Notifications** - `EMAIL_*`, `WHATSAPP_*`, `SMS_*`, `NOTIFICATION_LINK_BASE_URL`, `OUTBOX_POLL_INTERVAL_MS`
- **Payments** - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYMENTS_TEST_MODE`
- **Seed/demo** - `SEED_DEMO`, `DEMO_OWNER_EMAIL`, `DEMO_OWNER_PASSWORD`, `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`
- **Optional** - `REDIS_URL` (Socket.IO Redis adapter + shared cache), reserved Google OAuth and storage variables

The web app reads `NEXT_PUBLIC_API_URL` (API origin without `/api/v1`, e.g. `http://localhost:4000`), `NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_DEMO_MODE` from `apps/web/.env.local`; local development defaults to `http://localhost:4000`, `http://localhost:3000` and demo mode off. These values are baked in at build time.

### Integrations in test mode

Without third-party credentials the app stays fully usable:

- Email, WhatsApp and SMS deliveries are recorded as `SIMULATED` in the notification delivery log.
- Billing runs in test mode: creating a checkout returns `mode: 'test'` and the dashboard activates the plan through the local-only `/billing/dev-activate` endpoint (disabled in production).
- Redis is optional; when omitted, realtime and caching run in-process.

See [docs/integrations.md](docs/integrations.md) for enabling real providers.

---

## Documentation

- [Architecture](docs/architecture.md) - packages, request lifecycle, multi-tenancy, RLS, queue engine, realtime, outbox, billing, frontend structure
- [Database schema](docs/database-schema.md) - domains, tables, enums, constraints, RLS, migrations and seed
- [API documentation](docs/api-documentation.md) - conventions, auth, error format, endpoint reference, Socket.IO events
- [Deployment](docs/deployment.md) - build, migrations, production configuration, hardening checklist
- [Integrations](docs/integrations.md) - Razorpay, email/WhatsApp/SMS providers, Redis, reserved integrations

---

<div align="center">

### Built by Rishabh

[GitHub](https://github.com/theonlyRishabh) - [Portfolio](https://rish4bh.is-a.dev) - [rishabhgg2004@gmail.com](mailto:rishabhgg2004@gmail.com)

<sub>QueueLess - skip the waiting room, not your turn.</sub>

</div>
