import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  createBranch,
  createPlatformAdmin,
  createTestApp,
  registerOwner,
  resetDatabase,
  type RegisteredOwner,
  type TestContext,
} from './helpers';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
  await resetDatabase(ctx.owner);
});

afterAll(async () => {
  await ctx.close();
});

describe('billing', () => {
  it('lists the public plans in display order', async () => {
    const res = await api(ctx.server).get('/billing/plans').expect(200);
    expect(res.body.map((p: any) => p.code)).toEqual(['FREE', 'STARTER', 'PROFESSIONAL', 'ENTERPRISE']);
    expect(res.body[0]).toMatchObject({ priceMonthlyInPaise: 0, maxBranches: 1 });
  });

  it('starts every new organization on the Free plan and enforces its limits', async () => {
    const owner = await registerOwner(ctx.server, { businessName: 'Free Tier Co' });
    const sub = await api(ctx.server, { token: owner.token, orgId: owner.orgId }).get('/billing/subscription').expect(200);
    expect(sub.body.plan.code).toBe('FREE');
    expect(sub.body.usage.branches).toBe(0);

    await createBranch(ctx.server, owner, { name: 'First Branch' });

    const second = await api(ctx.server, { token: owner.token, orgId: owner.orgId })
      .post('/branches')
      .send({ name: 'Second Branch', addressLine: '45 Second Street', city: 'Sonipat', state: 'Haryana' });
    expect(second.status).toBe(403);
    expect(second.body.code).toBe('PLAN_LIMIT_REACHED');
  });

  it('checks out in test mode, activates a paid plan and lifts the limits', async () => {
    const owner = await registerOwner(ctx.server, { businessName: 'Upgrade Co' });
    const authed = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    await createBranch(ctx.server, owner, { name: 'Only Branch' });

    const checkout = await authed.post('/billing/checkout').send({ planCode: 'PROFESSIONAL', billingCycle: 'MONTHLY' });
    expect([200, 201]).toContain(checkout.status);
    expect(checkout.body.mode).toBe('test');
    expect(typeof checkout.body.orderId).toBe('string');
    expect(checkout.body.amountInPaise).toBe(149900);

    const freeCheckout = await authed.post('/billing/checkout').send({ planCode: 'FREE', billingCycle: 'MONTHLY' });
    expect(freeCheckout.status).toBe(400);
    expect(freeCheckout.body.code).toBe('PLAN_NOT_PURCHASABLE');

    const activated = await authed.post('/billing/dev-activate').send({ planCode: 'PROFESSIONAL', billingCycle: 'MONTHLY' });
    expect([200, 201]).toContain(activated.status);
    expect(activated.body.plan.code).toBe('PROFESSIONAL');
    expect(activated.body.status).toBe('ACTIVE');

    const sub = await authed.get('/billing/subscription').expect(200);
    expect(sub.body.plan.code).toBe('PROFESSIONAL');
    expect(sub.body.plan.maxBranches).toBe(3);
    expect(sub.body.cancelAtPeriodEnd).toBe(false);

    const second = await api(ctx.server, { token: owner.token, orgId: owner.orgId })
      .post('/branches')
      .send({ name: 'Second Branch', addressLine: '45 Second Street', city: 'Sonipat', state: 'Haryana' })
      .expect(201);
    expect(second.body.name).toBe('Second Branch');

    const payments = await authed.get('/billing/payments').expect(200);
    expect(payments.body.length).toBeGreaterThanOrEqual(1);
    expect(payments.body[0]).toMatchObject({ status: 'PAID', provider: 'TEST' });

    const cancel = await authed.post('/billing/cancel').send({});
    expect([200, 201]).toContain(cancel.status);
    expect(cancel.body.cancelAtPeriodEnd).toBe(true);

    const cancelAgain = await authed.post('/billing/cancel').send({});
    expect([200, 201]).toContain(cancelAgain.status);
  });

  it('rejects dev activation of unknown plans and cancels on free plan', async () => {
    const owner = await registerOwner(ctx.server, { businessName: 'No Plan Co' });
    const authed = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const unknown = await authed.post('/billing/dev-activate').send({ planCode: 'GOLD', billingCycle: 'MONTHLY' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('PLAN_NOT_FOUND');

    const cancel = await authed.post('/billing/cancel').send({});
    expect(cancel.status).toBe(409);
    expect(cancel.body.code).toBe('NOTHING_TO_CANCEL');
  });
});

describe('platform administration', () => {
  let admin: { email: string; password: string; userId: string };
  let adminToken: string;
  let target: RegisteredOwner;

  beforeAll(async () => {
    admin = await createPlatformAdmin(ctx.owner);
    const login = await api(ctx.server).post('/auth/login').send({ email: admin.email, password: admin.password }).expect(200);
    adminToken = login.body.accessToken;
    target = await registerOwner(ctx.server, { businessName: 'Suspend Me LLC' });
    await createBranch(ctx.server, target, { name: 'Target Branch' });
  });

  it('forbids non-admin users from the super-admin API', async () => {
    const res = await api(ctx.server, { token: target.token }).get('/super-admin/overview').expect(403);
    expect(res.body.code).toBe('FORBIDDEN');
    await api(ctx.server).get('/super-admin/overview').expect(401);
  });

  it('returns platform overview, analytics, organizations, users and audit logs', async () => {
    const superAdmin = api(ctx.server, { token: adminToken });

    const overview = await superAdmin.get('/super-admin/overview').expect(200);
    expect(overview.body).toBeTruthy();
    expect(JSON.stringify(overview.body)).toContain('organization');

    const analytics = await superAdmin.get('/super-admin/analytics?days=30').expect(200);
    expect(analytics.body).toBeTruthy();

    const orgs = await superAdmin.get('/super-admin/organizations').expect(200);
    expect(orgs.body.total).toBeGreaterThanOrEqual(1);
    expect(orgs.body.items.some((o: any) => o.id === target.orgId)).toBe(true);

    const org = await superAdmin.get(`/super-admin/organizations/${target.orgId}`).expect(200);
    expect(org.body).toMatchObject({ id: target.orgId, name: 'Suspend Me LLC' });

    const users = await superAdmin.get('/super-admin/users').expect(200);
    expect(users.body.items.some((u: any) => u.email === target.email)).toBe(true);

    const logs = await superAdmin.get('/super-admin/audit-logs').expect(200);
    expect(Array.isArray(logs.body.items)).toBe(true);
    expect(logs.body.total).toBeGreaterThanOrEqual(1);

    const plans = await superAdmin.get('/super-admin/plans').expect(200);
    expect(plans.body).toHaveLength(4);
    const payments = await superAdmin.get('/super-admin/payments').expect(200);
    expect(Array.isArray(payments.body.items)).toBe(true);
    const subscriptions = await superAdmin.get('/super-admin/subscriptions').expect(200);
    expect(Array.isArray(subscriptions.body.items)).toBe(true);
  });

  it('suspends and restores an organization, blocking tenant access while suspended', async () => {
    const superAdmin = api(ctx.server, { token: adminToken });
    const tenant = api(ctx.server, { token: target.token, orgId: target.orgId });

    await tenant.get('/branches').expect(200);

    const suspend = await superAdmin
      .post(`/super-admin/organizations/${target.orgId}/suspend`)
      .send({ reason: 'Suspicious activity under review' })
      .expect(201);
    expect(suspend.body.status).toBe('SUSPENDED');

    const blocked = await tenant.get('/branches').expect(403);
    expect(blocked.body.code).toBe('ORG_SUSPENDED');

    // Billing and support remain reachable while suspended so the org can recover.
    await tenant.get('/support/tickets').expect(200);

    const restore = await superAdmin.post(`/super-admin/organizations/${target.orgId}/restore`).send({}).expect(201);
    expect(restore.body.status).toBe('ACTIVE');
    await tenant.get('/branches').expect(200);
  });

  it('manages platform admins and settings', async () => {
    const superAdmin = api(ctx.server, { token: adminToken });
    const email = `ops-${randomUUID().slice(0, 8)}@example.test`;
    const created = await superAdmin
      .post('/super-admin/admins')
      .send({ name: 'Ops Admin', email, password: 'PlatformPass!234' })
      .expect(201);
    expect(created.body).toMatchObject({ email, name: 'Ops Admin' });

    const login = await api(ctx.server).post('/auth/login').send({ email, password: 'PlatformPass!234' }).expect(200);
    const token = login.body.accessToken as string;
    await api(ctx.server, { token }).get('/super-admin/overview').expect(200);

    const admins = await superAdmin.get('/super-admin/admins').expect(200);
    const adminItems = Array.isArray(admins.body) ? admins.body : admins.body.items;
    expect(adminItems.some((a: any) => a.email === email)).toBe(true);

    await superAdmin.put('/super-admin/settings').send({ key: 'maintenance_mode', value: { enabled: false } }).expect(200);
    const settings = await superAdmin.get('/super-admin/settings').expect(200);
    const settingItems = Array.isArray(settings.body) ? settings.body : settings.body.items;
    expect(settingItems.some((s: any) => s.key === 'maintenance_mode')).toBe(true);

    const selfRevoke = await api(ctx.server, { token }).delete(`/super-admin/admins/${created.body.userId}`);
    expect(selfRevoke.status).toBe(400);
    expect(selfRevoke.body.code).toBe('CANNOT_REVOKE_SELF');

    const revoke = await superAdmin.delete(`/super-admin/admins/${created.body.userId}`);
    expect([200, 204]).toContain(revoke.status);
    await api(ctx.server, { token }).get('/super-admin/overview').expect(403);
  });

  it('supports the organization-side support ticket flow', async () => {
    const owner = await registerOwner(ctx.server, { businessName: 'Support Co' });
    const tenant = api(ctx.server, { token: owner.token, orgId: owner.orgId });
    const ticket = await tenant
      .post('/support/tickets')
      .send({ subject: 'Cannot print QR posters', description: 'The poster download fails on my laptop.', priority: 'HIGH' })
      .expect(201);
    expect(ticket.body.ticketNumber).toMatch(/^SUP-/);

    const superAdmin = api(ctx.server, { token: adminToken });
    const list = await superAdmin.get('/super-admin/support-tickets').expect(200);
    expect(list.body.items.some((t: any) => t.id === ticket.body.id)).toBe(true);

    await superAdmin
      .post(`/super-admin/support-tickets/${ticket.body.id}/messages`)
      .send({ body: 'We are looking into this and will update you shortly.' })
      .expect(201);

    const detail = await tenant.get(`/support/tickets/${ticket.body.id}`).expect(200);
    expect(detail.body.messages.length).toBeGreaterThanOrEqual(2);

    await tenant.post(`/support/tickets/${ticket.body.id}/close`).send({}).expect(201);
    const closedReply = await tenant.post(`/support/tickets/${ticket.body.id}/messages`).send({ body: 'One more thing' });
    expect(closedReply.status).toBe(409);
    expect(closedReply.body.code).toBe('TICKET_CLOSED');
  });
});
