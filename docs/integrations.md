# Integrations

QueueLess runs completely in local/test mode without any third-party accounts. This guide explains how to turn each integration live.

All secret credentials live only in the API environment (`.env` at the repository root). Only variables prefixed `NEXT_PUBLIC_` are exposed to the browser.

---

## 1. Customer notifications (Email, WhatsApp, SMS)

### How notifications flow

1. Queue events (`TOKEN_CREATED`, `TURN_APPROACHING`, `TURN_CALLED`, `QUEUE_PAUSED`, `QUEUE_CLOSED`, `TOKEN_CANCELLED`) are written to the transactional outbox.
2. The outbox processor (`apps/api/src/events/outbox.processor.ts`) reads the committed state and asks `NotificationsService.enqueueTokenEvent` to create `notification_deliveries` rows.
3. For each event, the organization's preferences (`settings.notifications`; editable in **Dashboard -> Settings -> Notifications**) decide which channels are used: any subset of `WHATSAPP`, `SMS`, `EMAIL`.
4. Message text comes from the organization's `notification_templates` for that event + channel (seeded with defaults from `packages/shared/src/templates.ts`; editable in the same settings screen). Placeholders such as `{customer_name}`, `{token_number}`, `{business_name}`, `{queue_name}`, `{position}`, `{counter_name}` are rendered before sending.
5. The worker processes pending deliveries in batches with attempt tracking and retries. Every attempt ends as `SENT`, `SIMULATED`, `FAILED` or `SKIPPED`, all visible in **Dashboard -> Notifications -> Delivery log** and the organization delivery endpoint.

If a customer has no email/phone (or the event has no matching channel/recipient), no delivery is created for that channel. The `Settings -> Notifications` screen also displays each channel's current mode (`live` or `test`).

### Test mode (default)

When a channel's credentials are missing, the API logs a simulated delivery (`[whatsapp:simulated] ...`, `[sms:simulated] ...`, `[email:simulated] ...`) and records the delivery with status `SIMULATED` and a synthetic provider id. No external request is made. This makes the full pipeline testable locally.

### Email (Resend-compatible API)

The email adapter (`apps/api/src/notifications/mailer.service.ts`) posts to `https://api.resend.com/emails` with the organization's branded HTML layout.

```env
EMAIL_PROVIDER_API_KEY=re_xxxxxxxxxxxxxxxxxxxx
EMAIL_FROM=QueueLess <no-reply@yourdomain.com>
```

- Create an API key in Resend (or an API-compatible gateway if you adapt the URL), verify your sending domain, and set `EMAIL_FROM` to a verified sender.
- `EMAIL_PROVIDER_API_KEY` is also used for platform emails such as verification, password reset and staff invitations.

### WhatsApp (Meta Cloud API)

The WhatsApp adapter (`notifications.service.ts`) sends text messages through the Meta Cloud API:

```env
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_PHONE_NUMBER_ID=123456789012345
WHATSAPP_TEMPLATE_LANG=en
```

- Create a Meta app with the WhatsApp product, link a phone number and generate a permanent system-user access token.
- Recipients are normalized to digits (a leading `+` is stripped; 10-digit Indian numbers are prefixed with `91`).
- The adapter sends `type: 'text'` messages. Meta only allows free-form text inside the 24-hour customer service window that opens when the customer messages you first. For business-initiated messages outside that window, Meta requires approved template messages; configure `providerTemplateName` on templates and extend the adapter to send `type: 'template'` if you need this in production. `WHATSAPP_TEMPLATE_LANG` is reserved for that template language.

### SMS (generic HTTP gateway)

The SMS adapter posts JSON to your provider endpoint:

```env
SMS_PROVIDER_URL=https://sms.provider.example/api/send
SMS_PROVIDER_API_KEY=your-api-key
SMS_SENDER_ID=QLESS
```

Request sent by the API:

```http
POST {SMS_PROVIDER_URL}
Authorization: Bearer {SMS_PROVIDER_API_KEY}
Content-Type: application/json

{ "to": "<recipient>", "sender": "QLESS", "message": "<rendered body>" }
```

Any provider accepting this contract (or a thin middleware/function that translates it to your provider such as MSG91, Twilio, Gupshup, etc.) works. A non-2xx response marks the attempt failed and it will be retried; the response JSON may contain `id` or `messageId` to store as the provider message id.

### Links and testing

- `NOTIFICATION_LINK_BASE_URL` (defaults to `WEB_APP_URL`) is used to build ticket links inside messages.
- `OUTBOX_POLL_INTERVAL_MS` controls how quickly the worker picks up new events (default 750ms).
- To verify live delivery: enable the channel in preferences, trigger an event (join a queue / call a token), then inspect **Dashboard -> Notifications -> Delivery log** for `SENT` and the provider message id.
- To test locally, keep credentials empty and confirm `SIMULATED` entries appear.

---

## 2. Payments (Razorpay)

Billing (`apps/api/src/billing`) supports Razorpay Checkout for Indian customers; prices are stored in paise. Without keys, the system uses a local test mode.

### Local test mode (default)

- `PAYMENTS_TEST_MODE=true` (the default) or missing Razorpay keys put checkout into `mode: 'test'`.
- `POST /billing/checkout` records a `Payment` row and returns test checkout details; the dashboard then calls `POST /billing/dev-activate` to activate the chosen plan for the organization (with a `CREATED`/test payment record). `dev-activate` is rejected when `PAYMENTS_TEST_MODE=false` or `NODE_ENV=production`.
- The dashboard labels test mode clearly and the Super Admin payments list still shows the resulting payments.

### Going live

```env
RAZORPAY_KEY_ID=rzp_live_xxxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxxxxxx
RAZORPAY_WEBHOOK_SECRET=xxxxxxxxxxxxxxxxxxxx
PAYMENTS_TEST_MODE=false
NODE_ENV=production
```

1. Create a Razorpay account, generate API keys (Key ID + Key Secret) and set them in `.env`.
2. Set `NODE_ENV=production` and `PAYMENTS_TEST_MODE=false`.
3. Add a webhook in the Razorpay dashboard pointing to `https://<api-domain>/api/v1/billing/webhook/razorpay` with the events you want to reconcile (e.g. `payment.captured`, `payment.failed`, `order.paid`), and set `RAZORPAY_WEBHOOK_SECRET` to the webhook secret shown there.
4. Ensure `WEB_APP_URL` and `CORS_ORIGINS` use HTTPS so the browser can open Razorpay Checkout from the dashboard.

### Checkout flow

1. Owner opens **Dashboard -> Billing & plan**, chooses monthly/yearly and a plan.
2. `POST /billing/checkout { planCode, billingCycle }`:
   - Live mode: API creates an order via `POST https://api.razorpay.com/v1/orders` (amount in paise), stores a `Payment` with `providerOrderId` and returns `{ mode: 'razorpay', orderId, amountInPaise, currency, keyId, planName, prefill, organizationName, ... }`.
   - Test mode: returns `{ mode: 'test', ... }`.
3. In `razorpay` mode the web page dynamically loads `https://checkout.razorpay.com/v1/checkout.js`, opens Checkout with the returned order and prefill, and on success calls `POST /billing/verify` with `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }`. The API verifies the HMAC-SHA256 signature with `RAZORPAY_KEY_SECRET`, marks the payment `PAID`, activates the subscription and returns the updated `SubscriptionDto`.
4. The webhook endpoint verifies `X-Razorpay-Signature` against the raw request body using `RAZORPAY_WEBHOOK_SECRET` and reconciles payments/subscriptions idempotently (useful when the browser closes before verification completes). Invalid signatures are rejected.
5. `POST /billing/cancel` sets `cancelAtPeriodEnd`; access continues until `currentPeriodEnd` (shown in the dashboard and overview page). Plan overrides by platform admins are recorded in the audit trail.

### Notes

- Plan prices, limits and features are stored in `subscription_plans` and editable in **Super Admin -> Plans** (enter rupees in the UI; the API stores paise).
- Usage limits (`branches`, `staff`, `counters`, `tokensThisMonth` against plan limits) are visible in billing; enforce additional quotas at the application layer if your commercial policy requires hard caps.
- Payment records keep provider ids and raw notes (`payments.notes`) for reconciliation.

---

## 3. Redis (optional)

Set `REDIS_URL` (e.g. `redis://localhost:6379`) to enable multi-instance realtime and shared caching. Queue correctness never depends on Redis: all tokens, locks and sequences are in PostgreSQL. Without `REDIS_URL`, Socket.IO uses the in-process adapter and everything still works on a single API instance (clients also poll as a fallback). `docker-compose.yml` includes a Redis service for local use.

---

## 4. Contact form and support inbox

- Public **Contact** page (`/contact`) posts to `POST /public/contact` and stores a `contact_inquiries` record; the Super Admin **Support tickets** page reads both organization support tickets and these enquiries.
- Organization support tickets (`/support/tickets`) are tenant-scoped; platform admins can view, prioritize, reply and change status from **Super Admin -> Support tickets** (`PATCH /super-admin/support-tickets/:id`, `POST .../messages`). Replies appear in the organization's ticket thread.

---

## 5. Reserved integrations

The following variables exist in `.env.example` for future use and are not wired into the application yet:

- **Google OAuth:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` - reserved; only email/password auth is implemented.
- **File storage:** `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, `STORAGE_SECRET_KEY`, `STORAGE_ENDPOINT` - reserved. Organization logos are accepted as URLs (`logoUrl`) in Settings and profile pages; direct uploads are not implemented.

---

## 6. Web app environment

`apps/web/.env.local` (or `.env.production` before building):

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_DEMO_MODE=true
```

- `NEXT_PUBLIC_API_URL` is the API origin without `/api/v1` (the client appends `/api/v1`) and must be the origin the browser can reach for both REST and Socket.IO (the client derives the socket origin from it).
- `NEXT_PUBLIC_DEMO_MODE=true` shows the one-click demo login buttons on `/login` and test-mode labels in billing. Set it to `false` in production.
- These values are baked into the client bundle at build time, so rebuild after changing them.
