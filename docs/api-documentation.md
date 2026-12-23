# QueueLess API Documentation

Interactive OpenAPI docs are served by the API in non-production environments at **http://localhost:4000/api/docs** (Swagger UI with bearer auth persistence). This page summarises conventions and the endpoint surface.

## Base URL and conventions

- Base URL: `http://localhost:4000/api/v1` (configurable via `API_PORT`; all routes below are relative to this prefix).
- Content type: `application/json` (except `GET /analytics/export` which returns `text/csv`, and `POST /billing/webhook/razorpay` which verifies the raw request body).
- IDs are UUIDs; timestamps are ISO 8601 UTC strings; calendar dates are `YYYY-MM-DD`; money is integer **paise** (`amountInPaise`, `priceMonthlyInPaise`, ...).
- Token numbers are daily per queue: `<prefix><3-digit sequence>` (e.g. `Q001`).
- List endpoints that are paginated return `{ items, total, page, pageSize, totalPages }` and accept `page` (1-based) and `pageSize` query params.

### Request headers

| Header | When | Purpose |
| --- | --- | --- |
| `Authorization: Bearer <accessToken>` | Authenticated routes | Staff/owner/admin access token (the `ql_access` cookie is accepted as a fallback) |
| `X-Organization-Id: <uuid>` | Organization-scoped routes | Selects the active tenant/membership. Defaults to the user's first active membership when omitted |
| `Idempotency-Key: <string>` | Join / walk-in creation | Prevents duplicate tokens on retry (also accepted in the body as `idempotencyKey` for public joins) |
| `X-Request-Id: <string>` | Optional | Echoed back on the response and included in error payloads/logs |

### Auth model

- `POST /auth/login`, `POST /auth/register`, `POST /auth/refresh`, `POST /auth/accept-invite` return `{ user, memberships, accessToken, expiresIn }` and set refresh cookies (`ql_refresh` scoped to `/api/v1/auth`; `ql_access` for convenience).
- Access tokens are short-lived JWTs (default 15 minutes). Send `POST /auth/refresh` (cookie) or simply retry with the refresh cookie to obtain a new one; refresh tokens rotate.
- Organization permissions are evaluated from the caller's active membership role: `OWNER`, `BRANCH_MANAGER`, `RECEPTIONIST`, `SERVICE_STAFF`. Permission strings (from `@queueless/shared/permissions`): `org:read`, `org:update`, `org:billing`, `org:settings`, `branch:read`, `branch:manage`, `service:read`, `service:manage`, `counter:read`, `counter:manage`, `staff:read`, `staff:manage`, `queue:read`, `queue:operate`, `queue:manage`, `token:create`, `token:cancel`, `customer:read`, `customer:manage`, `analytics:read`, `notifications:manage`, `display:manage`. Owners have all; branch managers have all except `org:update`, `org:billing`, `org:settings`; receptionists handle queues/tokens/customers; service staff can operate queues and read config.
- Super-admin routes (`/super-admin/*`) require `user.isPlatformAdmin` (the `platform_admins` table), independent of organization membership.
- The API validates every body/query with Zod and re-checks authorization on the server; UI permission gates are convenience only.

### Error format

All errors return a consistent JSON body:

```json
{
  "statusCode": 400,
  "code": "VALIDATION_ERROR",
  "message": "Invalid email",
  "details": { "issues": [{ "path": "email", "message": "Invalid email", "code": "invalid_string" }] },
  "requestId": "uuid"
}
```

- `details` is omitted when not applicable. Validation failures (400 `VALIDATION_ERROR`) include `details.issues` with `path`, `message`, `code`; the web client maps them to form fields.
- Common codes: `VALIDATION_ERROR` / `BAD_REQUEST` / `UNAUTHENTICATED` / `FORBIDDEN` / `NOT_FOUND` / `CONFLICT` / `RATE_LIMITED` / `INTERNAL_ERROR`, plus explicit domain codes such as `QUEUE_PAUSED`, `QUEUE_CLOSED`, `TOKEN_NOT_WAITING`, `INVALID_TOKEN_TRANSITION`, `INVALID_CREDENTIALS`, `EMAIL_NOT_VERIFIED`, `PAYMENTS_NOT_CONFIGURED`, `TEST_MODE_DISABLED`.
- Not-found and permission errors for resources in another organization are indistinguishable from resource-not-found (RLS hides rows; the API returns 404).

### Rate limits

- Global default: 600 requests per minute per IP/client.
- Sensitive auth endpoints use tighter limits: login/register/refresh/forgot/reset/verify 10-20 requests per minute as annotated on the controller. Responses return 429 with `code: RATE_LIMITED`.
- Throttling is skipped when `NODE_ENV=test` or `DISABLE_THROTTLE=true`.

---

## Endpoint reference

Legend: **Auth** = none (public), **Bearer** = signed-in user (no org needed), **Tenant** = Bearer + active organization permission(s).

### Health

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | none | `{ status: 'ok', service, version, environment, database: 'up' \| 'down', uptimeSeconds, timestamp }` |

### Auth (`/auth`)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | none | Create user + organization (owner membership, trial subscription, defaults: branches, counters, templates). Returns session. |
| POST | `/auth/login` | none | Email + password. Returns `{ user, memberships, accessToken, expiresIn }` and sets cookies. |
| POST | `/auth/refresh` | refresh cookie | Rotate refresh token and return a fresh session. |
| POST | `/auth/logout` | refresh cookie / Bearer | Revoke session and clear cookies. |
| GET | `/auth/me` | Bearer | `{ user: AuthUser, memberships: MembershipSummary[] }` (includes `isPlatformAdmin`). |
| PATCH | `/auth/me` | Bearer | Update own profile (`name`, `phone`, `avatarUrl`). Returns `AuthUser`. |
| POST | `/auth/change-password` | Bearer | `{ currentPassword, newPassword }` -> `{ ok: true }`; revokes other sessions. |
| POST | `/auth/forgot-password` | none | Sends reset link when the email exists (always 200-style response). |
| POST | `/auth/reset-password` | none | `{ token, newPassword }`. |
| POST | `/auth/verify-email` | none | `{ token }`. |
| POST | `/auth/resend-verification` | Bearer | Re-sends the verification email. |
| GET | `/auth/invite/:token` | none | Validates an invite token and returns invite/org details. |
| POST | `/auth/accept-invite` | none | `{ token, name?, password }` to activate the invited membership and sign in. |

### Organizations (`/organizations/current`, Tenant)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/organizations/current` | `org:read` | Current organization profile, settings and plan fields. |
| PATCH | `/organizations/current` | `org:update` | Update profile, branding (`logoUrl`), contact/address, `timezone`, `settings` (brand color, tagline, guest join, display defaults, notification prefs). Empty strings allowed for optional fields to clear them. |
| GET | `/organizations/current/onboarding` | `org:read` | `{ onboardingCompletedAt, completed, steps: [{ key, title, done }] }` |
| PATCH | `/organizations/current/onboarding` | `org:update` | Advance/complete onboarding (`step?`, `completed?`). |
| GET | `/organizations/current/notification-prefs` | `org:read` | `{ prefs, templates, channels: [{ channel, configured, mode }] }` |
| PUT | `/organizations/current/notification-prefs` | `notifications:manage` | `{ prefs: { EVENT_KEY: ['WHATSAPP','SMS','EMAIL'] } }` for `TOKEN_CREATED`, `TURN_APPROACHING`, `TURN_CALLED`, `QUEUE_PAUSED`, `QUEUE_CLOSED`, `TOKEN_CANCELLED`. |
| PATCH | `/organizations/current/notification-templates/:id` | `notifications:manage` | `{ subject?, body, isActive }` |
| GET | `/organizations/current/deliveries` | `notifications:manage` | Paginated delivery log (`page`, `pageSize`). |
| GET | `/organizations/current/audit-logs` | `org:settings` | Paginated audit logs (`page`, `pageSize`, `search`). |

### Branches, services, counters (`Tenant`)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/branches` | `branch:read` | List branches with address, timezone, `isActive`, `publicId`, operating hours. |
| GET | `/branches/:id` | `branch:read` | Branch details. |
| POST | `/branches` | `branch:manage` | Create branch (name, code, address, phone/email, timezone, optional operating hours). |
| PATCH | `/branches/:id` | `branch:manage` | Update branch fields / active flag. |
| PUT | `/branches/:id/operating-hours` | `branch:manage` | Replace weekly hours `{ hours: [{ dayOfWeek, openTime, closeTime, isClosed }] }`. |
| DELETE | `/branches/:id` | `branch:manage` | Soft-delete a branch. |
| GET | `/services` | `service:read` | List services (with branch/queue summary). Query filters: `branchId`, `isActive`. |
| POST | `/services` | `service:manage` | Create service + its live queue (`name`, `branchId`, `prefix`, `avgDurationMinutes`, `priorityEnabled`, `maxDailyTokens`, `color`, `description`). |
| PATCH | `/services/:id` | `service:manage` | Update service fields. |
| DELETE | `/services/:id` | `service:manage` | Soft-delete a service. |
| GET | `/counters` | `counter:read` | List counters with linked services and assigned staff; filter by `branchId`. |
| POST | `/counters` | `counter:manage` | Create counter (`name`, `branchId`, `serviceIds`, `membershipIds`, `description`). |
| PATCH | `/counters/:id` | `counter:manage` | Update counter, links and active flag. |
| DELETE | `/counters/:id` | `counter:manage` | Soft-delete a counter. |

### Staff (`/staff`, Tenant)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/staff` | `staff:read` | List memberships (role, status, title, branches, counters, last login). |
| POST | `/staff` | `staff:manage` | Invite a staff member (`name`, `email`, `role`, `title?`, `branchIds`, `counterIds`). Returns membership; in non-production includes `devInviteToken`. Existing users become `INVITED` memberships directly. |
| POST | `/staff/:id/resend` | `staff:manage` | Re-issue the invite (returns fresh `devInviteToken` in non-production). |
| PATCH | `/staff/:id` | `staff:manage` | Update role, title, status (suspend/reactivate), branches and counters. Owner membership cannot be demoted/removed by non-owners. |
| DELETE | `/staff/:id` | `staff:manage` | Remove membership (not the owner). |

### Customers and appointments (`Tenant`)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/customers` | `customer:read` | Customer profiles for the org (`search`, `page`, `pageSize`) with visit stats and consent summary. |
| GET | `/appointments` | `customer:read` | List appointments (`from`, `to`, `branchId`, `status`, `search`, `page`, `pageSize`). |
| POST | `/appointments` | `customer:manage` | Book appointment (`branchId`, `serviceId`, `customerName`, `customerPhone`, `scheduledAt`, `notes?`). |
| PATCH | `/appointments/:id` | `customer:manage` | Reschedule or update status (`CANCELLED`, `NO_SHOW`, ...). |
| POST | `/appointments/:id/check-in` | `customer:manage` + `token:create` | Check in: creates a queue token linked to the appointment and marks it `CHECKED_IN`. Returns `{ appointment, token }`. |

### Displays (`/displays`, Tenant, `display:manage`)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/displays` | List TV displays (branch, linked queue, layout, theme, `isActive`, `lastSeenAt`, `publicDisplayId`). |
| POST | `/displays` | Create display (`name`, `branchId`, `queueId?`, `layout`, `theme`, `showNextCount`, `audioEnabled`). Returns the display including `publicDisplayId`. |
| PATCH | `/displays/:id` | Update name/queue/layout/theme/options/active state. |
| DELETE | `/displays/:id` | Revoke/delete a display. |

### Queues and tokens (`Tenant`)

| Method | Path | Permission | Description |
| --- | --- | --- | --- |
| GET | `/queues` | `queue:read` | List queues for the org with today's counts, status, `publicId`, ETA and branch/service info. |
| GET | `/queues/:id` | `queue:read` | `StaffQueueSnapshot`: `{ queue, stats, counters, waiting, skipped, nowServing, serverTime }`. |
| PATCH | `/queues/:id` | `queue:manage` | Update queue settings (priority policy, name, settings). |
| POST | `/queues/:id/pause` | `queue:operate` | Pause the queue (`{ reason? }`). |
| POST | `/queues/:id/resume` | `queue:operate` | Resume a paused queue. |
| POST | `/queues/:id/close` | `queue:operate` | Close the queue for today (`{ reason? }`); waiting tokens expire. |
| POST | `/queues/:id/reopen` | `queue:operate` | Reopen a closed queue (new session/day if needed). |
| POST | `/queues/:id/call-next` | `queue:operate` | Call the next waiting token, preferring priority then FIFO (`{ counterId? }`, optional `Idempotency-Key`). Returns `{ snapshot, token, message? }`. |
| GET | `/queues/:id/tokens` | `queue:read` | List tokens for the queue (`date`, `status`, pagination). |
| POST | `/queues/:id/tokens` | `token:create` | Create a walk-in token (`customerName`, `customerPhone?`, `customerEmail?`, `priority?`, `priorityReason?`, `notes?`, `source?`). |
| GET | `/tokens` | `queue:read` | Search/list tokens across the org (`queueId`, `date`, `status`, `search`, pagination). |
| GET | `/tokens/:id` | `queue:read` | Token detail with events. |
| POST | `/tokens/:id/call` | `queue:operate` | Call a specific waiting token (`{ counterId? }`). |
| POST | `/tokens/:id/recall` | `queue:operate` | Re-announce a called/serving token (`{ counterId? }`). |
| POST | `/tokens/:id/start` | `queue:operate` | Start service for a called token (`{ counterId? }`). |
| POST | `/tokens/:id/complete` | `queue:operate` | Complete the serving token, optionally immediately calling the next one (`{ callNext?: boolean }`). |
| POST | `/tokens/:id/skip` | `queue:operate` | Skip a called token (`{ reason? }`). |
| POST | `/tokens/:id/no-show` | `queue:operate` | Mark as no-show (`{ reason? }`). |
| POST | `/tokens/:id/cancel` | `token:cancel` | Cancel a waiting/called token (`{ reason? }`). |
| POST | `/tokens/:id/reinsert` | `queue:operate` | Reinsert a skipped/no-show token (`{ priority? }`). |
| POST | `/tokens/:id/transfer` | `queue:operate` | Move a token to another queue (`{ targetQueueId, reason? }`), issuing a new token number. |

All mutating queue/token endpoints return `{ snapshot, token?, message? }` and broadcast after commit.

### Analytics (`Tenant`, `analytics:read`)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/analytics` | Overview for `from`/`to` (YYYY-MM-DD, default today) and optional `branchId`: `kpis`, daily series, hourly distribution, per-service/counter breakdown. |
| GET | `/analytics/export` | CSV download: `report=daily` or `report=tokens` with the same filters. |

### Notifications (`/notifications`, Bearer)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/notifications` | Paginated staff notifications (`page`, `pageSize`, optional `unread=true`); includes `unreadCount`. Optionally scoped to an org via `X-Organization-Id`. |
| POST | `/notifications/read-all` | Mark all notifications read (`{ updated }`). |
| POST | `/notifications/:id/read` | Mark one notification read. |

### Billing (`/billing`)

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/billing/plans` | none | Public plans (`PlanDto[]`), ordered by `sortOrder`. |
| GET | `/billing/subscription` | Tenant `org:billing` | Current subscription with plan and live usage (`branches`, `staff`, `counters`, `tokensThisMonth`). |
| GET | `/billing/payments` | Tenant `org:billing` | Payment history (latest first). |
| POST | `/billing/checkout` | Tenant `org:billing` | `{ planCode, billingCycle: 'MONTHLY' \| 'YEARLY' }` -> `CheckoutResponse` (`mode: 'test' | 'razorpay'`, amounts, `keyId`, prefill, ...). |
| POST | `/billing/verify` | Tenant `org:billing` | `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` -> `SubscriptionDto` after HMAC verification. |
| POST | `/billing/dev-activate` | Tenant `org:billing` | Local test-mode activation `{ planCode, billingCycle }`; disabled in production or when `PAYMENTS_TEST_MODE=false`. |
| POST | `/billing/cancel` | Tenant `org:billing` | Toggle `cancelAtPeriodEnd`; body `{}`. Returns updated subscription. |
| POST | `/billing/webhook/razorpay` | none (signature) | Razorpay webhook reconciled idempotently using `X-Razorpay-Signature` over the raw body. |

### Support (`/support`, Tenant `org:read`)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/support/tickets` | List tickets for the organization (with last message and status). |
| POST | `/support/tickets` | Create ticket `{ subject, description, priority }`. |
| GET | `/support/tickets/:id` | Ticket detail with conversation thread. |
| POST | `/support/tickets/:id/messages` | Add a reply `{ body }`. |
| POST | `/support/tickets/:id/close` | Close/reopen handling of own ticket. |

### Super admin (`/super-admin`, Bearer + platform admin)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/super-admin/overview` | Platform KPIs: organization/user/token counts, MRR/ARR, subscription distribution, recent organizations and activity. |
| GET | `/super-admin/analytics?days=30` | Signups by day, tokens by day, revenue by month, plan distribution, top organizations (`days` 7-365). |
| GET | `/super-admin/organizations?page&pageSize&search&status&planCode` | Paginated organizations with owner, plan, status, usage. |
| GET | `/super-admin/organizations/:id` | Organization detail (admins, subscription, usage, audit summary). |
| PATCH | `/super-admin/organizations/:id` | Override `{ name?, planCode?, planStatus? }`. |
| POST | `/super-admin/organizations/:id/suspend` | `{ reason }` - suspends workspace access. |
| POST | `/super-admin/organizations/:id/restore` | Restore a suspended workspace. |
| GET | `/super-admin/users?page&pageSize&search&role` | All users with memberships. |
| GET | `/super-admin/admins` | List platform admins. |
| POST | `/super-admin/admins` | Create a new user and grant platform admin `{ name, email, password }`. |
| POST | `/super-admin/admins/grant` | Promote an existing user `{ email }`. |
| DELETE | `/super-admin/admins/:userId` | Revoke platform admin (self-revocation rejected). |
| GET | `/super-admin/plans` | All plans (public and hidden). |
| POST | `/super-admin/plans` | Create plan (prices in paise, limits, `features: string[]`, flags). |
| PATCH | `/super-admin/plans/:id` | Update plan. |
| GET | `/super-admin/subscriptions?page&pageSize&search&status` | Paginated subscriptions with org, plan, period. |
| GET | `/super-admin/payments?page&pageSize&status` | Paginated payments (all providers/test mode). |
| GET | `/super-admin/support-tickets?page&pageSize&search&status&priority` | Support inbox (dashboard tickets + contact enquiries). |
| GET | `/super-admin/support-tickets/:id` | Ticket/thread detail. |
| PATCH | `/super-admin/support-tickets/:id` | Update `{ status?, priority?, assignedToId? }`. |
| POST | `/super-admin/support-tickets/:id/messages` | Reply `{ body, status? }` (optionally changes status). |
| GET | `/super-admin/audit-logs?page&pageSize&search&action` | Platform-wide audit trail. |
| GET | `/super-admin/settings` | `PlatformSetting[]` (`key`, JSON `value`, timestamps). |
| PUT | `/super-admin/settings` | Upsert `{ key, value }` (key lowercase `[a-z0-9_]{2,60}`, value any JSON). |

### Public (`/public`, no auth)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/public/join/:branchPublicId` | Branch landing info: organization branding, branch details, opening state/hours, services with queue status, live waiting counts and ETA. |
| GET | `/public/queues/:publicId` | Same `PublicJoinInfo` for the branch that owns this queue (used to resolve a queue link directly). |
| POST | `/public/queues/:publicId/join` | Join queue: `{ customerName, customerPhone?, customerEmail?, consent, whatsappConsent?, idempotencyKey }`. Returns `{ publicId, tokenNumber, accessKey?, ticket? }`. Requires `consent: true`; enforces guest/phone rules from org settings; records consents; deduplicates via `idempotencyKey`/`Idempotency-Key`. |
| GET | `/public/tickets/:publicId?key=<accessKey>` | `PublicTicketView` for tracking (requires the ticket's access key). Includes `serverTime`, status, position, ETA, now serving, `canCancel`. |
| POST | `/public/tickets/lookup` | `{ tickets: [{ publicId, key }] }` -> `PublicTicketSummary[]` (used by "My tickets"). Invalid entries are simply omitted. |
| POST | `/public/tickets/:publicId/cancel` | `{ key, reason? }` - customer cancellation; allowed only while waiting/called (`canCancel`). |
| POST | `/public/contact` | Contact form `{ name, email, phone?, subject, message, businessName? }` -> `{ ok: true }` (creates a contact inquiry / support ticket for the platform). |
| GET | `/public/displays/:publicDisplayId` | `DisplayView` for the TV screen (branding, layout/theme, now serving, next tokens, announcement, queue status). |
| POST | `/public/displays/:publicDisplayId/heartbeat` | Updates `lastSeenAt` for the device; returns `{ ok: true, serverTime }`. |

---

## Socket.IO (realtime)

- URL: `ws://localhost:4000/socket.io` (default namespace, path `/socket.io`, CORS restricted to `CORS_ORIGINS`).
- Handshake auth: `io(url, { auth: { token: accessToken } })`. Unauthenticated sockets are disconnected.
- On connect, the socket joins `user:{userId}` automatically.
- Client -> server:
  - `subscribe` with one of:
    - `{ type: 'org', organizationId }` (members only; joins `org:{orgId}`)
    - `{ type: 'queue', queueId }` (staff with `queue:read`; joins `queue:{queueId}`, and `org:{orgId}`)
    - `{ type: 'ticket', publicId, key }` (ticket access key; joins `ticket:{publicId}`)
    - `{ type: 'display', publicDisplayId }` (joins `queue-display:{queueId}` for the display's queue)
  - `unsubscribe` with the same payload.
  - All events accept an optional ack callback `(res: { ok: boolean, error?: string }) => void`.
- Server -> client events (names in `@queueless/shared/events`):
  - `queue:updated`, `queue:paused`, `queue:resumed`, `queue:closed`, `token:created`, `token:called`, `token:recalled`, `token:serving`, `token:completed`, `token:skipped`, `token:cancelled`, `token:no_show`, `token:reinserted`, `token:updated` - payload `{ eventId, type, queueId, organizationId, branchId, eventType, at, snapshot, tokenNumber? }`.
  - `ticket:updated` - `{ eventId, ticket: PublicTicketView }`.
  - `display:updated` - `{ eventId, displayId, view: DisplayView }`.
  - `notification:new` - `{ eventId, notification }` for staff inbox updates.
- Polling fallbacks used by the web app: queue console snapshot every 12s when socket is disconnected, ticket page every 8s (stops on terminal states), display every 5s, dashboard overview every 20-30s, notifications via the header.

## Example flows

### Staff login and call next

```bash
BASE=http://localhost:4000/api/v1
TOKEN=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"owner@citycare.dev","password":"DemoPass!234"}' | jq -r .accessToken)
ORG=$(curl -s $BASE/auth/me -H "Authorization: Bearer $TOKEN" | jq -r '.memberships[0].organizationId')

# list queues
curl -s $BASE/queues -H "Authorization: Bearer $TOKEN" -H "X-Organization-Id: $ORG"

# call next (queue id from the list above)
curl -s -X POST $BASE/queues/<queueId>/call-next -H "Authorization: Bearer $TOKEN" \
  -H "X-Organization-Id: $ORG" -H 'Content-Type: application/json' -d '{}'
```

### Customer join, track, cancel (no auth)

```bash
# join
JOIN=$(curl -s -X POST $BASE/public/queues/citycare-sonipat-general/join -H 'Content-Type: application/json' \
  -d '{"customerName":"Priya Sharma","customerPhone":"+919876543210","consent":true,"whatsappConsent":false,"idempotencyKey":"demo-1"}')
PUBLIC_ID=$(echo "$JOIN" | jq -r .publicId)
KEY=$(echo "$JOIN" | jq -r .accessKey)

# track
curl -s "$BASE/public/tickets/$PUBLIC_ID?key=$KEY"

# cancel
curl -s -X POST "$BASE/public/tickets/$PUBLIC_ID/cancel" -H 'Content-Type: application/json' \
  -d "{\"key\":\"$KEY\",\"reason\":\"Changed my mind\"}"
```

### Webhook verification notes

`POST /billing/webhook/razorpay` expects the raw JSON body and header `X-Razorpay-Signature` (HMAC-SHA256 of the raw body using `RAZORPAY_WEBHOOK_SECRET`). It responds `{ received: true }` for handled/ignored events and rejects invalid signatures with 400.
