# QueueLess Architecture

## 1. High-level shape

```
                         +----------------------------------------------+
 Browser (customer)      |  apps/web - Next.js 16 App Router (port 3000) |
 Browser (staff/owner)   |  marketing / customer portal / dashboard /    |
 Browser (super admin)   |  super-admin / TV display                     |
 TV screen               +------------------------+---------------------+
                                                  | REST /api/v1 + Socket.IO
                                                  v
                         +----------------------------------------------+
                         |  apps/api - NestJS 11 (port 4000)             |
                         |  auth, orgs, branches, services, counters,    |
                         |  staff, customers, displays, queue engine,    |
                         |  public, notifications, analytics, billing,   |
                         |  support, super-admin, outbox, realtime       |
                         +--------+--------------------------+----------+
                                  | Prisma (RLS transaction) | Socket.IO rooms
                                  v                          v
                         +--------------------+     +----------------------+
                         | PostgreSQL 17      |     | In-process adapter,  |
                         | (source of truth,  |     | or Redis adapter     |
                         | RLS + outbox)      |     | when REDIS_URL is set|
                         +--------------------+     +----------------------+
                                  ^
                                  | outbox processor polls
                         +--------+-----------------------------+
                         | Notification adapters (email,       |
                         | WhatsApp, SMS - test mode fallback)  |
                         | + Razorpay REST API (when configured)|
                         +--------------------------------------+
```

PostgreSQL is the single source of truth for queue state and correctness. Realtime delivery is an optimisation: every page also polls (or refetches on focus) so the product still works if sockets are unavailable.

## 2. Packages

| Package | Responsibility |
| --- | --- |
| `@queueless/database` | Prisma schema + generated client, SQL migrations (including RLS SQL), typed `PrismaClient` export and the seed script |
| `@queueless/shared` | DTO/interfaces shared by API and web, role/permission matrix, queue constants, Socket.IO room/event names, templates, formatting and waiting-time helpers (unit tested) |
| `@queueless/validation` | Zod request schemas used by API pipes and reusable by clients (unit tested) |
| `@queueless/api` | NestJS application: REST controllers, guards, queue engine, outbox worker, Socket.IO gateway, Swagger |
| `@queueless/web` | Next.js application: marketing, auth, onboarding, dashboard, super-admin, customer portal, TV display |

Packages are built in dependency order by `pnpm build:packages` (shared -> validation -> database generate/build). The API imports built package outputs; the web app consumes `@queueless/shared` types and helpers.

## 3. API request lifecycle

1. **Bootstrap** (`apps/api/src/main.ts`): Helmet, cookie parser, CORS with credentials for configured origins, `trust proxy`, global prefix `api/v1`, Swagger at `/api/docs` outside production. Raw body capture is enabled for Razorpay webhook signature verification.
2. **Guards** (registered globally in order):
   - `JwtAuthGuard` - accepts `Authorization: Bearer <token>` or the `ql_access` cookie. Routes marked `@Public()` bypass it; `@OptionalAuth()` allows anonymous access where useful.
   - `OrganizationGuard` - resolves the tenant context from `X-Organization-Id` (or the user's default active membership) and verifies an active membership. Platform-level routes (`/auth`, `/public`, `/super-admin`, `/billing/plans`) opt out or handle tenancy themselves.
   - `PermissionsGuard` - enforces `@RequirePermissions(...)` using the role matrix in `@queueless/shared/permissions`.
   - `PlatformAdminGuard` - enforces `@RequirePlatformAdmin()` for `/super-admin/*`.
3. **Validation**: controllers use `ZodPipe` (`ZBody`, `ZQuery`, `ZParam`) with schemas from `@queueless/validation`; unknown fields are stripped and failures throw `VALIDATION_ERROR` (400) with `details.issues`.
4. **Errors**: services throw `AppException(code, message, status, details)`; a global exception filter serializes all failures to `{ statusCode, code, message, details?, requestId }`.
5. **Rate limiting**: `@nestjs/throttler` guards auth endpoints (and a global default) to slow credential stuffing and abuse.
6. **Auditing**: mutations write `audit_logs` rows with actor, action, entity, IP/user agent and metadata.

### Authentication and sessions

- Access token: JWT (`sub`, `email`, `isPlatformAdmin`, `jti`, `exp`) with configurable TTL (`ACCESS_TOKEN_TTL_SECONDS`, default 900s). Returned in the login/register/refresh response and also set as the `ql_access` cookie.
- Refresh token: opaque, stored hashed in `sessions`, sent as `ql_refresh` cookie scoped to `/api/v1/auth`, rotated on every refresh. Logout revokes the session.
- Email verification and password reset use single-use, hashed tokens with expiry (`email_verification_tokens`, `password_reset_tokens`).
- Staff invitations create a pending membership + invite token; `POST /auth/accept-invite` activates the membership and signs the user in. In non-production the API returns `devInviteToken`/links so the flow can be tested without an email provider.
- The web `AuthProvider` stores the access token, refreshes transparently on 401 (`api()` retries once), keeps memberships/active organization in state, and exposes `can(permission)` for UI gating (the API always re-checks).

## 4. Multi-tenancy and Row-Level Security

- Runtime database role: `queueless_app` - `NOBYPASSRLS`, least-privilege grants on tables/sequences.
- Every tenant table carries `organization_id` and has RLS policies that compare it to `current_setting('app.current_org_id', true)` (fail closed when unset).
- `DatabaseService.withTenant(orgId, fn)` opens a Prisma interactive transaction, sets `set_config('app.current_org_id', orgId, true)` and runs the callback. `withSystem(fn)` sets `app.bypass_rls = 'on'` for platform-level operations, auth lookups, outbox and public flows.
- Tenant isolation is enforced at the database layer even if an application query forgets a `where` clause. `apps/api/test/tenant-isolation.spec.ts` verifies this directly.

## 5. Queue engine

Located in `apps/api/src/queue` (`queue-engine.service.ts`, `queue.service.ts`, `queue-view.service.ts`, `token.service.ts`, `wait-time.service.ts`).

### Data model per queue

- `queues` - one live queue per active service (created with the service), status `OPEN | PAUSED | CLOSED`, token prefix, average service duration, `public_id` for customer joins, configurable priority.
- `queue_sessions` - one row per queue per service date (`YYYY-MM-DD` in the branch timezone) holding the day's status and open/close timestamps; a nightly-style rollover opens a new session on the first action of a new day.
- `daily_token_counters` - `(queue_id, service_date)` sequence row locked inside the queue transaction to issue gap-free daily token numbers like `Q001` (prefix + 3-digit sequence, widened as needed).
- `queue_tokens` - token lifecycle: `WAITING -> CALLED -> SERVING -> COMPLETED`, plus `SKIPPED` (re-insertable), `NO_SHOW`, `CANCELLED`, `EXPIRED`. Holds priority, source (`QR`, `WALK_IN`, `APPOINTMENT`, `STAFF`, `TRANSFER`), counter assignment, timestamps and a hashed access key.
- `queue_events` - append-only audit stream of every state transition (protected by a trigger that rejects `UPDATE`/`DELETE`).
- `idempotency_keys` - prevents duplicate joins/walk-ins from retries with the same `Idempotency-Key` header or body key.

### Concurrency and correctness

- **Queue-level mutations** (join, call-next, queue status changes) lock the queue row (`SELECT ... FOR UPDATE`) before reading state. Calls to rotate/choose waiting tokens use `FOR UPDATE SKIP LOCKED` so concurrent operators cannot be handed the same next token.
- **Token-level mutations** (call, recall, start, complete, skip, no-show, cancel, reinsert, transfer) resolve the token, then lock in a consistent order: queue row first, token row second. This avoids deadlocks and serializes competing actions (e.g. two staff members acting on one token).
- Every engine operation runs in a single PostgreSQL transaction that updates token rows, appends `queue_events`, writes the outbox event, and bumps stats; socket broadcasts happen only after commit.
- Invalid transitions are rejected with explicit domain error codes (e.g. calling a token that is not waiting, starting a token that is not called).
- **Call next** prefers the highest-priority waiting token (oldest first within a priority), falls back to FIFO, assigns an active counter when given, marks the token `CALLED`, and records `called_at`.
- **Transfer** moves a waiting/called token to another queue in the same organization, issuing a new token number in the target queue.
- **Waiting time** estimation uses recent average service duration per queue, number of active tokens ahead and available counters, returning a min/max range. Staff stats (waiting, called, serving, completed today, skipped today, avg wait, avg service) are computed in the same snapshot query.
- **Expiry**: when a queue closes, leftover waiting tokens are expired with events; skipped tokens can be re-inserted by staff at the tail or as priority.

### Snapshots and views

- `StaffQueueSnapshot` - full staff console state (queue, stats, waiting, skipped, now serving, counters).
- `PublicTicketView` - customer-safe ticket view (token number, status, position, people ahead, ETA, now serving, queue info, timestamps, `serverTime`).
- `DisplayView` - TV display state (layout, theme, announcement, now serving with counters, next tokens, queue status, branding).

These are recomputed from committed state and pushed over sockets.

## 6. Realtime (Socket.IO)

`apps/api/src/realtime` exposes a Socket.IO gateway on the default namespace at `/socket.io`:

- **Authentication:** the client must send the access token in the handshake (`auth.token`); anonymous sockets are disconnected. (Public ticket pages and TV displays use REST polling so they need no staff credentials.)
- **Rooms:** `user:{userId}` (auto-joined), `org:{orgId}`, `branch:{branchId}`, `queue:{queueId}`, `queue-display:{queueId}`, `ticket:{publicId}`.
- **Subscriptions:** after connecting, clients emit `subscribe` with `{ type: 'org' | 'queue' | 'ticket' | 'display', ... }`. The gateway verifies membership/permissions (queue staff, org member, ticket access key, display id) before joining the room; `unsubscribe` leaves rooms.
- **Events:** `queue:updated` / `token:*` events carry `{ eventId, type, snapshot, tokenNumber }`; `ticket:updated` carries the `PublicTicketView`; `display:updated` carries the `DisplayView`; `notification:new` informs staff inboxes. Event names and payloads are shared in `packages/shared/src/events.ts`.
- **Scaling:** when `REDIS_URL` is configured, `@socket.io/redis-adapter` fans events out across API instances; otherwise the in-process adapter is used.
- **Web hooks:** `apps/web/src/lib/socket.ts` provides `useQueueSocket`, `useTicketSocket`, `useDisplaySocket` and `useUserSocket`. The console falls back to 12s polling when the socket is not connected. Public ticket tracking polls every 8s (stops on terminal states), the TV display polls every 5s and sends a heartbeat every 30s, and the dashboard header polls notifications.

## 7. Outbox, events and notifications

- Domain mutations enqueue `outbox_events` in the same transaction, so no notification or broadcast is lost if the process crashes mid-request.
- `OutboxProcessor` runs in every API instance: it polls every `OUTBOX_POLL_INTERVAL_MS` (default 750ms) and on in-process kicks. It claims pending rows with `FOR UPDATE SKIP LOCKED` (status `PENDING -> PROCESSING`, up to 5 attempts with retry/backoff/`available_at`), rebuilds the committed view, broadcasts Socket.IO events, and asks `NotificationsService.enqueueTokenEvent` to create customer notification deliveries.
- Notification pipeline:
  1. Organization preferences (`settings.notifications` / `/organizations/current/notification-prefs`) map each event (`TOKEN_CREATED`, `TURN_APPROACHING`, `TURN_CALLED`, `QUEUE_PAUSED`, `QUEUE_CLOSED`, `TOKEN_CANCELLED`) to channels (`WHATSAPP`, `SMS`, `EMAIL`).
  2. Templates (`notification_templates`) are looked up per org + event + channel, with built-in defaults from `@queueless/shared/templates`; placeholders like `{customer_name}`, `{token_number}`, `{business_name}`, `{queue_name}`, `{position}`, `{counter_name}` are rendered.
  3. `notification_deliveries` rows are created (`PENDING`) and processed in batches: adapters send through configured providers (email API, WhatsApp Cloud API, generic SMS HTTP) or record `SIMULATED` deliveries in test mode. Failures retry with attempt tracking and end as `FAILED` with an error message visible in the dashboard delivery log and super-admin support views.
  4. Staff in-app notifications live in `notifications` and are pushed with `notification:new` plus the header bell polling.
- "Turn approaching" notifications are generated when a waiting token's position/ETA crosses the configured threshold (`APPROACHING_THRESHOLD` in shared constants).

## 8. Billing

`apps/api/src/billing` implements subscription billing with Razorpay:

- Public plans (`GET /billing/plans`) power the pricing page and in-app plan picker. Prices are stored in paise (`priceMonthlyInPaise`, `priceYearlyInPaise`), with limits (`maxBranches`, `maxStaff`, `maxCounters`, `maxMonthlyTokens`) and feature lists.
- `GET /billing/subscription` returns the current subscription with plan and live usage (branches, staff, counters, tokens this month).
- **Checkout** (`POST /billing/checkout`):
  - With Razorpay keys configured and test mode disabled: creates a Razorpay order through the REST API, stores a `PENDING` `Payment` row and returns `{ mode: 'razorpay', orderId, amountInPaise, currency, keyId, prefill, ... }`. The web loads `https://checkout.razorpay.com/v1/checkout.js`, opens Razorpay Checkout, then calls `POST /billing/verify` with `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`; the API verifies the HMAC signature and activates the subscription, recording the payment.
  - In test mode (no keys or `PAYMENTS_TEST_MODE=true`): creates a `Payment` row and returns `{ mode: 'test', ... }`; the web calls `POST /billing/dev-activate` which is only enabled when `PAYMENTS_TEST_MODE=true` and `NODE_ENV !== production`.
  - `POST /billing/webhook/razorpay` verifies the webhook signature against the raw request body and reconciles order/payment status idempotently (handles activation and failures).
- `POST /billing/cancel` toggles `cancelAtPeriodEnd`, keeping access until the period ends.
- A plan change (including downgrade to Free) updates the subscription period and resets/keeps usage tracking; `AuditLog` and `PlatformSetting` records are updated accordingly. Subscription changes also update the organization's `planCode`/`planStatus` view fields used by the platform console.
- The platform admin can override an organization's plan/status for support cases; every change is audited.

## 9. Analytics

`apps/api/src/analytics` computes KPIs and series over a date range and optional branch filter: token totals, served/completed, cancelled, no-show rate, skipped, average wait, average service time, peak hours histogram, daily breakdown, per-service and per-counter/staff performance. `/analytics/export?report=daily|tokens` streams CSV. The web dashboard renders charts with Recharts and offers CSV downloads.

## 10. Web app structure

```
apps/web/src/
  app/
    (marketing)/        landing, pricing, contact, privacy, terms
    (auth)/             login, register, forgot/reset password, verify-email, invite/[token]
    onboarding/         guided workspace setup
    dashboard/          overview, queues, queue/[id] console, branches, services, counters,
                        staff, appointments, customers, displays, analytics, notifications,
                        billing, support, settings
    super-admin/        layout guard + overview, organizations, users, plans, subscriptions,
                        payments, support, audit-logs, admins, settings
    join/[qrId]/        branch landing from QR
    q/[publicId]/       join form
    ticket/[ticketId]/  live ticket tracking
    my-tickets/         on-device ticket history (lookup by stored keys)
    help/               customer FAQ + contact form
    display/[publicDisplayId]/  fullscreen TV display
  components/           ui primitives (Modal, Toast, PageHeader, StatCard, ...), marketing shell,
                        dashboard shell, customer shell, walk-in modal
  lib/                  api client (auth refresh, org header, error normalization), auth context,
                        socket hooks, formatting, ticket storage, platform DTO types
```

- **Rendering:** server components for static marketing layouts; interactive pages are client components using TanStack Query with explicit query keys per organization, mutation invalidation and polling fallbacks.
- **Auth context** (`lib/auth.tsx`): bootstraps from the access token, loads `/auth/me` (memberships + `isPlatformAdmin`), stores the active organization id, handles login/logout/refresh, and exposes role permissions (`can`).
- **API client** (`lib/api.ts`): typed `api<T>()` wrapper adding `Authorization` + `X-Organization-Id`, automatic single retry after refresh on 401, JSON error normalization (`errorMessage`, `fieldErrors`), blob download helper `apiDownload`. `Demo mode` controls one-click login buttons and the billing test-mode UI.
- **Design system:** Tailwind with CSS variables/tokens in `globals.css` (`.card`, `.btn-primary`, `.input`, `.badge-*`, tables, focus states), brand color per organization on customer-facing pages, dark/light TV display themes, accessible labels and focus-visible styles.

## 11. Deployment topology

- API instances are stateless apart from the optional Redis adapter; any number can run behind a load balancer. The outbox processor tolerates multiple instances thanks to `FOR UPDATE SKIP LOCKED` claiming.
- Web is a standard Next.js production server (`next start`) or can be exported behind a CDN for static pages; dynamic routes (`/q/*`, `/ticket/*`, `/display/*`, `/invite/*`, `/join/*`, `/dashboard/queue/*`) are server-rendered on demand.
- Required stateful services: PostgreSQL 17. Optional: Redis.
- See [deployment.md](deployment.md) for the production checklist.
