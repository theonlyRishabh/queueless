# Database Schema

QueueLess uses PostgreSQL 17 with Prisma 6. The schema lives in `packages/database/prisma/schema.prisma`; migrations (including hand-written RLS SQL) live in `packages/database/prisma/migrations`; the Prisma client is generated into `packages/database/generated/client` and re-exported through `@queueless/database`.

- **Owner / migration role:** `DIRECT_URL` (`queueless`) runs migrations, seed and Prisma Studio; as table owner it bypasses RLS.
- **Runtime role:** `DATABASE_URL` (`queueless_app`, `NOBYPASSRLS`) is used by the API. Every tenant query runs inside a transaction with `app.current_org_id` set (RLS enforced) or with `app.bypass_rls = 'on'` for system operations.
- **Naming:** Prisma models are PascalCase; tables/columns are snake_case via `@@map`/`@map`.

## Migrations

| Migration | Contents |
| --- | --- |
| `20261222182453_init` | Full schema, enums, indexes, foreign keys, plus `sql/rls.sql`: RLS policies on `organizations` and every tenant-owned table, least-privilege grants for `queueless_app`, default privileges and the append-only trigger on `queue_events` |
| `20261223000000_notification_processing` | Notification delivery processing fields/statuses and supporting indexes for outbox/notification workers |

`packages/database/prisma/sql/rls.sql` is the reference copy of the RLS and grants SQL applied in the init migration.

## Row-Level Security

- `organizations`: policy `tenant_isolation` allows rows where `id = current_setting('app.current_org_id')::uuid` or `app.bypass_rls = 'on'`.
- All tenant tables (`subscriptions`, `payments`, `organization_memberships`, `branches`, `operating_hours`, `services`, `counters`, `counter_services`, `counter_assignments`, `staff_assignments`, `queues`, `queue_tokens`, `queue_events`, `queue_sessions`, `daily_token_counters`, `idempotency_keys`, `customer_profiles`, `customer_consents`, `notification_templates`, `notification_deliveries`, `notifications`, `appointments`, `support_tickets`, `support_messages`, `audit_logs`, `display_devices`, `outbox_events`): policy checks `organization_id = current_setting('app.current_org_id')::uuid OR app.bypass_rls = 'on'` for both `USING` and `WITH CHECK`. With no context, rows are invisible and writes are rejected (fail closed).
- Grants: `USAGE` on schema `public`, `SELECT/INSERT/UPDATE/DELETE` on all tables and `USAGE/SELECT` on all sequences for `queueless_app`, plus default privileges for future objects.
- `queue_events` is append-only: trigger `queue_events_append_only` rejects `UPDATE` and `DELETE`.
- Global/platform tables (`users`, `sessions`, token tables, `platform_admins`, `subscription_plans`, `contact_inquiries`, `platform_settings`) are not tenant-scoped and are accessed by the API through system-scoped transactions with explicit authorization checks.

## Domains and tables

### Identity and platform

| Table | Purpose / key fields |
| --- | --- |
| `users` | Accounts for owners, staff, admins and customers: unique `email`, `password_hash` (bcrypt), name, phone, avatar, `email_verified_at`, `last_login_at`, soft delete `deleted_at` |
| `sessions` | Refresh-token sessions: `user_id`, unique `refresh_token_hash`, user agent/IP, `expires_at`, `revoked_at`, `last_used_at` |
| `password_reset_tokens` / `email_verification_tokens` | Single-use hashed tokens with expiry and `used_at` |
| `platform_admins` | Grants platform console access (`user_id` PK, `granted_by_id`) |
| `platform_settings` | Key/value JSON platform configuration (`key` PK, `value`, `updated_by_id`, `updated_at`) |
| `subscription_plans` | Plan catalogue: unique `code`, name, description, monthly/yearly price in paise, currency, limits (`max_branches`, `max_staff`, `max_counters`, `max_monthly_tokens`), `features` (string array), `is_active`, `is_public`, `sort_order` |
| `contact_inquiries` | Public contact form submissions (name, email, phone, business, message, source, status, timestamps) |

### Organizations and billing

| Table | Purpose / key fields |
| --- | --- |
| `organizations` | Tenant root: unique `slug`, name, category, branding (`logo_url`, `settings` JSON incl. brand color, notification preferences, display defaults), contact/address fields, `timezone`, `currency`, `status` (`ACTIVE`/`SUSPENDED`), `demo_mode`, onboarding step/completion, soft delete |
| `subscriptions` | One current subscription per org: `plan_id`, `status` (`TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`), `billing_cycle` (`MONTHLY`/`YEARLY`), period start/end, `trial_ends_at`, `cancel_at_period_end`, `canceled_at` |
| `payments` | Checkout attempts and completed payments: unique `provider_order_id` and `provider_payment_id`, `provider` (`RAZORPAY`), `amount_in_paise`, `currency`, `status` (`CREATED`, `PAID`, `FAILED`, `REFUNDED`), `method`, `notes`, `paid_at` |

### Team and locations

| Table | Purpose / key fields |
| --- | --- |
| `organization_memberships` | User <-> org link: unique `(organization_id, user_id)`, `role` (`OWNER`, `BRANCH_MANAGER`, `RECEPTIONIST`, `SERVICE_STAFF`), `status` (`ACTIVE`, `INVITED`, `SUSPENDED`), title, invite token hash/expiry, inviter |
| `branches` | Physical locations: unique `public_id` (QR link), name, code, address, phone/email, `timezone`, `is_active`, settings, soft delete |
| `operating_hours` | Per branch + weekday (0-6): `open_time`, `close_time`, `is_closed`; unique `(branch_id, day_of_week)` |
| `staff_assignments` | Restrict a membership to branches (unique `(membership_id, branch_id)`) |
| `services` | Services offered at a branch: name, description, token `prefix`, color, `avg_duration_minutes`, `priority_enabled`, `max_daily_tokens`, `is_active`, soft delete |
| `counters` | Desks/rooms at a branch: name, description, `is_active`, soft delete |
| `counter_services` | Counter <-> service many-to-many (unique pair) |
| `counter_assignments` | Counter <-> membership staff assignment (unique pair) |

### Queue domain

| Table | Purpose / key fields |
| --- | --- |
| `queues` | Live queue per service: unique `service_id`, `name`, unique `public_id`, `prefix`, `status` (`OPEN`, `PAUSED`, `CLOSED`), `priority_policy`, `last_called_at`, `paused_at`, `closed_at`, `settings` |
| `queue_sessions` | Per queue per `service_date`: day status, `opened_at`, `paused_at`, `closed_at`, opener/closer, daily `totals`; unique `(queue_id, service_date)` |
| `daily_token_counters` | Gap-free sequence per queue + `service_date`: `last_sequence`; unique `(queue_id, service_date)` |
| `queue_tokens` | The token ledger: `service_date`, `sequence`, `token_number` (unique per queue/date/sequence), unique `public_id`, `access_key_hash`, customer name/phone/email/profile link, notes, `priority` + reason, `status` (`WAITING`, `CALLED`, `SERVING`, `COMPLETED`, `SKIPPED`, `CANCELLED`, `NO_SHOW`, `EXPIRED`), `source` (`QR`, `WALK_IN`, `APPOINTMENT`), lifecycle timestamps, cancellation reason/actor, `counter_id`, `called_by_id`, `completed_by_id`, `actual_service_seconds`, `estimated_wait_at_join`, optional `appointment_id`, `idempotency_key`, `is_demo`. Indexed for waiting-order queries: `(queue_id, service_date, status, priority, joined_at)` |
| `queue_events` | Append-only transition log: queue/token refs, `type`, `actor_type` (`USER`, `CUSTOMER`, `SYSTEM`), actor id/name, JSON `metadata`, `created_at` |
| `idempotency_keys` | Unique `(scope, key)` with `ref_public_id` to deduplicate joins/walk-ins and other side-effecting requests |
| `customer_profiles` | Per-org customer directory: unique `(organization_id, phone)`, name/email, optional user link, `total_visits`, `last_visit_at` |
| `customer_consents` | Privacy/WhatsApp consent records per profile/phone/channel/purpose with grant/revoke timestamps and source |
| `appointments` | Advance bookings: customer name/phone, `scheduled_at`, `status` (`BOOKED`, `CHECKED_IN`, `COMPLETED`, `CANCELLED`, `NO_SHOW`), notes; optional link from the checked-in token |

### Notifications, support, displays and audit

| Table | Purpose / key fields |
| --- | --- |
| `notification_templates` | Per org + event key + channel: `subject`, `body`, optional provider template name, `is_active`; unique `(organization_id, key, channel)` |
| `notification_deliveries` | Outbound customer message queue/log: token ref, `event_key`, `channel` (`WHATSAPP`, `SMS`, `EMAIL`), recipient, rendered subject/body, `status` (`PENDING`, `PROCESSING`, `SENT`, `SIMULATED`, `FAILED`, `SKIPPED`), attempts/max attempts, provider message id, error, unique `idempotency_key`, `scheduled_at`, `sent_at` |
| `notifications` | In-app staff notifications: user, org, title, body, type, link, `read_at` |
| `support_tickets` | Unique `ticket_number`, creator, subject, description, `priority` (`LOW`, `MEDIUM`, `HIGH`, `URGENT`), `status` (`OPEN`, `IN_PROGRESS`, `WAITING`, `RESOLVED`, `CLOSED`), assignee |
| `support_messages` | Thread messages: ticket ref, author id/name, `is_staff`, body |
| `audit_logs` | Actor, action, `entity_type`, `entity_id`, JSON metadata, IP, user agent, `created_at`; indexed by `(organization_id, created_at)` and `(action, created_at)` |
| `display_devices` | TV displays: unique `public_display_id`, branch and optional queue link, name, `layout` (`CLASSIC`, `GRID`, `COMPACT`), `theme`, `show_next_count`, `audio_enabled`, `is_active`, `revoked_at`, `last_seen_at` |
| `outbox_events` | Transactional outbox: `organization_id`, `queue_id`, `event_type`, JSON `payload`, `status` (`PENDING`/`PROCESSING`/`DONE`/`FAILED`), attempts, `available_at`, `processed_at`, `last_error`; indexed `(status, available_at)` |

## Key integrity rules

- Unique constraints that protect correctness: token sequence `(queue_id, service_date, sequence)`, one queue per service, one session per queue/day, one customer profile per org/phone, unique idempotency `(scope, key)`, unique notification delivery `idempotency_key`, unique Razorpay order/payment ids.
- Foreign keys use `onDelete: Cascade` or `SetNull`/restrict as appropriate; soft delete (`deleted_at`) is used for orgs, users, branches, services, counters so historical tokens remain valid.
- `queue_events` mutations beyond `INSERT` are blocked by trigger.
- JSON columns (`settings`, `metadata`, `payload`, `totals`, `notes`, `value`) hold flexible, non-relational details.

## Seed data (`packages/database/src/seed.ts`)

`pnpm db:seed` wipes existing data and generates deterministic demo content (seeded RNG):

- Subscription plans: Free, Starter, Professional, Enterprise.
- Super admin `admin@queueless.app`.
- **City Care Clinic** (`city-care-clinic`): branches `citycare-sonipat`, `citycare-rohtak`; queues `citycare-sonipat-general`, `citycare-sonipat-dental`, `citycare-sonipat-followup`, `citycare-rohtak-general`, `citycare-rohtak-dental`; counters; TV display `citycare-sonipat-display`; owner, manager, reception and doctor/dentist users; rich historical tokens/events across the last days plus today's waiting/called/serving state; notifications, support ticket and contact inquiry.
- **Style Studio Salon** (`style-studio-salon`): branch `Panipat - GT Road`, services Haircut & Styling and Beard Trim & Shape, owner/reception/stylist users, sample tokens.
- **Advanced Diagnostics** (`advanced-diagnostics`): a fresh workspace for onboarding flows.

Credentials are listed in the root [README](../README.md#demo-accounts).
