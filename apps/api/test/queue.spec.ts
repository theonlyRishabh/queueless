import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  createBranch,
  createService,
  createTestApp,
  registerOwner,
  resetDatabase,
  type RegisteredOwner,
  type TestContext,
} from './helpers';

let ctx: TestContext;
let owner: RegisteredOwner;
let branch: any;
let service: any;
let queueId: string;
let queuePublicId: string;

async function joinQueue(name: string, phone: string, extra: Record<string, unknown> = {}) {
  const res = await api(ctx.server)
    .post(`/public/queues/${queuePublicId}/join`)
    .send({ customerName: name, customerPhone: phone, consent: true, whatsappConsent: false, ...extra });
  return res;
}

async function tokenRow(publicId: string) {
  const row = await ctx.owner.queueToken.findUnique({ where: { publicId } });
  if (!row) throw new Error(`token ${publicId} not found`);
  return row;
}

beforeAll(async () => {
  ctx = await createTestApp();
  await resetDatabase(ctx.owner);
  owner = await registerOwner(ctx.server, { businessName: 'Queue Care Clinic' });
  branch = await createBranch(ctx.server, owner);
  service = await createService(ctx.server, owner, branch.id, { name: 'Consultation', prefix: 'A', avgDurationMinutes: 5 });
  queueId = service.queue.id;
  queuePublicId = service.queue.publicId;
});

afterAll(async () => {
  await ctx.close();
});

describe('queue lifecycle', () => {
  const joined: Array<{ publicId: string; tokenNumber: string; accessKey: string }> = [];

  it('issues sequential unique tokens to public customers', async () => {
    for (let i = 1; i <= 5; i += 1) {
      const res = await joinQueue(`Customer ${i}`, `+91987651000${i}`);
      expect(res.status).toBe(201);
      expect(res.body.publicId).toBeTruthy();
      expect(res.body.tokenNumber).toBeTruthy();
      expect(typeof res.body.accessKey).toBe('string');
      expect(res.body.ticket).toBeTruthy();
      joined.push({ publicId: res.body.publicId, tokenNumber: res.body.tokenNumber, accessKey: res.body.accessKey });
    }
    const numbers = joined.map((t) => t.tokenNumber);
    expect(new Set(numbers).size).toBe(5);
    expect(numbers[0]).toBe('A001');
    for (const n of numbers) expect(n).toMatch(/^A\d{3}$/);
  });

  it('replays idempotent joins and blocks duplicate active phone numbers', async () => {
    const key = `idem-${randomUUID()}`;
    const first = await joinQueue('Idem User', '+919876520001', { idempotencyKey: key }).then((r) => {
      expect(r.status).toBe(201);
      return r;
    });
    const replay = await joinQueue('Idem User', '+919876520001', { idempotencyKey: key }).then((r) => {
      expect(r.status).toBe(201);
      return r;
    });
    expect(replay.body.publicId).toBe(first.body.publicId);
    expect(replay.body.tokenNumber).toBe(first.body.tokenNumber);

    const duplicate = await joinQueue('Idem User Again', '+919876520001', { idempotencyKey: `other-${randomUUID()}` });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.code).toBe('ALREADY_IN_QUEUE');

    // Cancel this extra token with its ticket key so later counts stay predictable.
    const cancel = await api(ctx.server)
      .post(`/public/tickets/${first.body.publicId}/cancel`)
      .send({ key: first.body.accessKey, reason: 'Changed plans' });
    expect([200, 201]).toContain(cancel.status);
  });

  it('validates join payloads', async () => {
    const noConsent = await api(ctx.server)
      .post(`/public/queues/${queuePublicId}/join`)
      .send({ customerName: 'No Consent', customerPhone: '+919876530001', consent: false });
    expect(noConsent.status).toBe(400);
    expect(noConsent.body.code).toBe('VALIDATION_ERROR');

    const badName = await joinQueue('A', '+919876530002');
    expect(badName.status).toBe(400);
  });

  it('serves public ticket views with key auth only', async () => {
    const t = joined[0];
    const view = await api(ctx.server).get(`/public/tickets/${t.publicId}?key=${encodeURIComponent(t.accessKey)}`).expect(200);
    expect(view.body).toMatchObject({ publicId: t.publicId, tokenNumber: t.tokenNumber, status: 'WAITING' });
    expect(view.body.peopleAhead).toBe(0);

    const denied = await api(ctx.server).get(`/public/tickets/${t.publicId}`).expect(403);
    expect(denied.body.code).toBe('TICKET_ACCESS_DENIED');

    const wrongKey = await api(ctx.server).get(`/public/tickets/${t.publicId}?key=wrong-key-value-123`).expect(403);
    expect(wrongKey.body.code).toBe('TICKET_ACCESS_DENIED');
  });

  it('never double-calls a token under concurrent call-next requests', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const attempts = await Promise.all(
      Array.from({ length: 10 }, () => staff.post(`/queues/${queueId}/call-next`).send({})),
    );

    for (const res of attempts) expect(res.status).toBe(201);
    const called = attempts.map((r) => r.body.token).filter(Boolean);
    expect(called).toHaveLength(5);
    expect(new Set(called.map((t: any) => t.id)).size).toBe(5);
    const empty = attempts.filter((r) => !r.body.token);
    expect(empty).toHaveLength(5);
    for (const res of empty) expect(typeof res.body.message).toBe('string');

    const snapshot = await staff.get(`/queues/${queueId}`).expect(200);
    expect(snapshot.body.queue.status).toBe('OPEN');
    expect(snapshot.body.waiting).toHaveLength(0);
    expect(snapshot.body.nowServing).toHaveLength(5);
    for (const token of snapshot.body.nowServing) expect(token.status).toBe('CALLED');

    // Every original ticket now reflects the called state.
    const publicView = await api(ctx.server)
      .get(`/public/tickets/${joined[0].publicId}?key=${encodeURIComponent(joined[0].accessKey)}`)
      .expect(200);
    expect(publicView.body.status).toBe('CALLED');
    expect(publicView.body.calledAt).toBeTruthy();
  });

  it('auto-calls the next waiting customer when a service completes', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const first = await tokenRow(joined[0].publicId);
    const sixthJoin = await joinQueue('Customer 6', '+919876510006');
    expect(sixthJoin.status).toBe(201);
    const sixth = await tokenRow(sixthJoin.body.publicId);

    expect(first.status).toBe('CALLED');

    // Completing a CALLED token without starting the service is rejected.
    const tooEarly = await staff.post(`/tokens/${first.id}/complete`).send({});
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.code).toBe('INVALID_TRANSITION');

    await staff.post(`/tokens/${first.id}/start`).send({}).expect(201);
    const complete = await staff.post(`/tokens/${first.id}/complete`).send({}).expect(201);
    expect(complete.body.token?.id).toBe(first.id);
    expect(complete.body.autoCalled?.id).toBe(sixth.id);

    const completedRow = await tokenRow(joined[0].publicId);
    expect(completedRow.status).toBe('COMPLETED');
    expect(completedRow.completedAt).toBeTruthy();
    const sixthRow = await tokenRow(sixthJoin.body.publicId);
    expect(sixthRow.status).toBe('CALLED');

    // Track the 6th customer for later cleanup expectations.
    joined.push({ publicId: sixthJoin.body.publicId, tokenNumber: sixthJoin.body.tokenNumber, accessKey: sixthJoin.body.accessKey });
  });

  it('starts a service and rejects invalid transitions', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const second = await tokenRow(joined[1].publicId);
    const start = await staff.post(`/tokens/${second.id}/start`).send({}).expect(201);
    expect(start.body.token?.status).toBe('SERVING');
    expect(start.body.token?.servingStartedAt).toBeTruthy();

    const startAgain = await staff.post(`/tokens/${second.id}/start`).send({});
    expect(startAgain.status).toBe(409);
    expect(startAgain.body.code).toBe('INVALID_TRANSITION');

    const complete = await staff.post(`/tokens/${second.id}/complete`).send({}).expect(201);
    expect(complete.body.token?.status).toBe('COMPLETED');
    expect(complete.body.token?.actualServiceSeconds).toBeGreaterThanOrEqual(0);
  });

  it('skips a called token and allows reinserting it', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const third = await tokenRow(joined[2].publicId);
    const skip = await staff.post(`/tokens/${third.id}/skip`).send({ reason: 'Step out' }).expect(201);
    expect(skip.body.token?.status).toBe('SKIPPED');

    const reinsert = await staff.post(`/tokens/${third.id}/reinsert`).send({}).expect(201);
    expect(reinsert.body.token?.status).toBe('WAITING');
  });

  it('cancels waiting tokens from staff and public ticket endpoints', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const waitingRow = await tokenRow(joined[2].publicId);
    const cancel = await staff.post(`/tokens/${waitingRow.id}/cancel`).send({ reason: 'Customer left' }).expect(201);
    expect(cancel.body.token?.status).toBe('CANCELLED');

    const again = await staff.post(`/tokens/${waitingRow.id}/cancel`).send({});
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('INVALID_TRANSITION');

    const publicJoin = await joinQueue('Public Cancel', '+919876510007');
    expect(publicJoin.status).toBe(201);
    const publicCancel = await api(ctx.server)
      .post(`/public/tickets/${publicJoin.body.publicId}/cancel`)
      .send({ key: publicJoin.body.accessKey, reason: 'No longer needed' });
    expect([200, 201]).toContain(publicCancel.status);

    const view = await api(ctx.server)
      .get(`/public/tickets/${publicJoin.body.publicId}?key=${encodeURIComponent(publicJoin.body.accessKey)}`)
      .expect(200);
    expect(view.body.status).toBe('CANCELLED');
    expect(view.body.canCancel).toBe(false);
  });

  it('blocks joins and calling while paused, and blocks calling when closed', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });

    await staff.post(`/queues/${queueId}/pause`).send({}).expect(201);
    const pausedJoin = await joinQueue('Paused Person', '+919876510008');
    expect(pausedJoin.status).toBe(409);
    expect(pausedJoin.body.code).toBe('QUEUE_NOT_OPEN');
    const pausedCall = await staff.post(`/queues/${queueId}/call-next`).send({});
    expect(pausedCall.status).toBe(409);
    expect(pausedCall.body.code).toBe('QUEUE_PAUSED');

    const resume = await staff.post(`/queues/${queueId}/resume`).send({}).expect(201);
    expect(resume.body.snapshot?.queue?.status ?? resume.body.queue?.status).toBe('OPEN');

    await staff.post(`/queues/${queueId}/close`).send({}).expect(201);
    const closedJoin = await joinQueue('Closed Person', '+919876510009');
    expect(closedJoin.status).toBe(409);
    expect(closedJoin.body.code).toBe('QUEUE_NOT_OPEN');
    const closedCall = await staff.post(`/queues/${queueId}/call-next`).send({});
    expect(closedCall.status).toBe(409);
    expect(closedCall.body.code).toBe('QUEUE_CLOSED');

    const reopen = await staff.post(`/queues/${queueId}/reopen`).send({}).expect(201);
    expect(reopen.body.snapshot?.queue?.status ?? reopen.body.queue?.status).toBe('OPEN');
  });

  it('creates walk-in tokens from the staff console', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const res = await staff
      .post(`/queues/${queueId}/tokens`)
      .send({ customerName: 'Walk In', customerPhone: '+919876510010', priority: false })
      .expect(201);
    const token = res.body.token ?? res.body;
    expect(token.tokenNumber).toMatch(/^A\d+$/);
    expect(token.customerName).toBe('Walk In');
  });

  it('exposes queue snapshot, token listing, analytics and CSV export to staff', async () => {
    const staff = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const queues = await staff.get('/queues').expect(200);
    const queueItems = Array.isArray(queues.body) ? queues.body : queues.body.items;
    expect(queueItems.some((q: any) => q.id === queueId)).toBe(true);

    const tokens = await staff.get(`/queues/${queueId}/tokens`).expect(200);
    expect(Array.isArray(tokens.body.items)).toBe(true);
    expect(tokens.body.total).toBeGreaterThanOrEqual(8);

    const analytics = await staff.get('/analytics').expect(200);
    expect(analytics.body.kpis).toBeTruthy();
    expect(analytics.body.tokensByDay).toBeTruthy();

    const csv = await staff.get('/analytics/export?report=tokens').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('token_number');
    expect(csv.text).toContain('A001');
  });

  it('denies queue operations to unauthenticated and non-member callers', async () => {
    await api(ctx.server).post(`/queues/${queueId}/call-next`).send({}).expect(401);

    const outsider = await registerOwner(ctx.server, { businessName: 'Outsider Co' });
    const res = await api(ctx.server, { token: outsider.token, orgId: owner.orgId })
      .post(`/queues/${queueId}/call-next`)
      .send({})
      .expect(403);
    expect(res.body.code).toBe('ORG_ACCESS_DENIED');
  });
});
