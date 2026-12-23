import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, createTestApp, DEFAULT_PASSWORD, registerOwner, resetDatabase, type TestContext } from './helpers';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
  await resetDatabase(ctx.owner);
});

afterAll(async () => {
  await ctx.close();
});

describe('auth', () => {
  it('registers a business account with an organization, owner membership and auth cookies', async () => {
    const email = `new-${randomUUID().slice(0, 8)}@example.test`;
    const res = await api(ctx.server)
      .post('/auth/register')
      .send({
        accountType: 'business',
        name: 'Asha Verma',
        email,
        phone: '+919876500001',
        password: DEFAULT_PASSWORD,
        businessName: 'Asha Dental Studio',
        businessCategory: 'Dental',
      })
      .expect(201);

    expect(res.body.user).toMatchObject({ email, name: 'Asha Verma' });
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.memberships).toHaveLength(1);
    expect(res.body.memberships[0]).toMatchObject({
      organizationName: 'Asha Dental Studio',
      role: 'OWNER',
      organizationStatus: 'ACTIVE',
    });
    expect(typeof res.body.memberships[0].organizationId).toBe('string');

    const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
    const names = cookies.map((c) => c.split('=')[0]);
    expect(names).toContain('ql_access');
    expect(names).toContain('ql_refresh');
  });

  it('rejects duplicate registration with EMAIL_IN_USE', async () => {
    const owner = await registerOwner(ctx.server);
    const res = await api(ctx.server)
      .post('/auth/register')
      .send({
        accountType: 'business',
        name: 'Copy Cat',
        email: owner.email,
        phone: '+919876500002',
        password: DEFAULT_PASSWORD,
        businessName: 'Copy Clinic',
        businessCategory: 'Clinic',
      })
      .expect(409);
    expect(res.body.code).toBe('EMAIL_IN_USE');
  });

  it('validates the registration payload', async () => {
    const res = await api(ctx.server)
      .post('/auth/register')
      .send({ accountType: 'business', name: 'X', email: 'not-an-email', password: '123', businessName: '' })
      .expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.details?.issues)).toBe(true);
  });

  it('logs in, reads the profile and rejects bad credentials', async () => {
    const owner = await registerOwner(ctx.server);

    const bad = await api(ctx.server)
      .post('/auth/login')
      .send({ email: owner.email, password: 'WrongPassword!234' })
      .expect(401);
    expect(bad.body.code).toBeTruthy();

    const login = await api(ctx.server)
      .post('/auth/login')
      .send({ email: owner.email, password: owner.password })
      .expect(200);
    expect(typeof login.body.accessToken).toBe('string');
    expect(login.body.memberships[0].organizationId).toBe(owner.orgId);

    const me = await api(ctx.server, { token: login.body.accessToken }).get('/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ id: owner.userId, email: owner.email });
    expect(me.body.memberships).toHaveLength(1);
  });

  it('requires authentication for private routes', async () => {
    const res = await api(ctx.server).get('/auth/me').expect(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');

    const garbage = await api(ctx.server, { token: 'not-a-real-token' }).get('/auth/me').expect(401);
    expect(garbage.body.code).toBe('UNAUTHENTICATED');
  });

  it('refreshes the session via cookie rotation and revokes it on logout', async () => {
    const agent = request.agent(ctx.server);
    const email = `cookie-${randomUUID().slice(0, 8)}@example.test`;
    const register = await agent
      .post('/api/v1/auth/register')
      .send({
        accountType: 'business',
        name: 'Cookie Owner',
        email,
        phone: '+919876500003',
        password: DEFAULT_PASSWORD,
        businessName: 'Cookie Clinic',
        businessCategory: 'Clinic',
      })
      .expect(201);

    const refreshed = await agent.post('/api/v1/auth/refresh').send({}).expect(200);
    expect(typeof refreshed.body.accessToken).toBe('string');
    expect(refreshed.body.user).toMatchObject({ email });

    const token = refreshed.body.accessToken as string;
    await api(ctx.server, { token }).get('/auth/me').expect(200);

    // Replaying the pre-rotation refresh cookie must fail (reuse detection).
    const staleCookie = register.headers['set-cookie'] as unknown as string[];
    const staleRefresh = staleCookie.find((c) => c.startsWith('ql_refresh='))!.split(';')[0];
    const replay = await request(ctx.server)
      .post('/api/v1/auth/refresh')
      .set('Cookie', staleRefresh)
      .send({});
    expect(replay.status).toBe(401);

    // A fresh session: logout must revoke both cookie and bearer access.
    const login = await agent.post('/api/v1/auth/login').send({ email, password: DEFAULT_PASSWORD }).expect(200);
    const freshToken = login.body.accessToken as string;
    await api(ctx.server, { token: freshToken }).get('/auth/me').expect(200);
    await agent.post('/api/v1/auth/logout').send({}).expect(200);
    await api(ctx.server, { token: freshToken }).get('/auth/me').expect(401);
    await agent.post('/api/v1/auth/refresh').send({}).expect(401);
  });

  it('changes the password and invalidates the old one', async () => {
    const owner = await registerOwner(ctx.server);
    const newPassword = 'BrandNewPass!234';
    await api(ctx.server, { token: owner.token })
      .post('/auth/change-password')
      .send({ currentPassword: owner.password, newPassword })
      .expect(200);
    await api(ctx.server).post('/auth/login').send({ email: owner.email, password: owner.password }).expect(401);
    await api(ctx.server).post('/auth/login').send({ email: owner.email, password: newPassword }).expect(200);
  });

  it('responds generically to forgot-password for unknown and known emails', async () => {
    const owner = await registerOwner(ctx.server);
    const unknown = await api(ctx.server)
      .post('/auth/forgot-password')
      .send({ email: `nobody-${randomUUID().slice(0, 8)}@example.test` })
      .expect(200);
    expect(unknown.body.ok).toBe(true);
    const known = await api(ctx.server)
      .post('/auth/forgot-password')
      .send({ email: owner.email })
      .expect(200);
    expect(known.body.ok).toBe(true);
    expect(JSON.stringify(known.body)).not.toContain(owner.email);
  });
});
