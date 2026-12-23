import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  api,
  createBranch,
  createTestApp,
  DEFAULT_PASSWORD,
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

describe('tenant isolation', () => {
  let alpha: RegisteredOwner;
  let beta: RegisteredOwner;
  let alphaBranch: any;
  let betaBranch: any;

  beforeAll(async () => {
    alpha = await registerOwner(ctx.server, { businessName: 'Alpha Clinic' });
    beta = await registerOwner(ctx.server, { businessName: 'Beta Clinic' });
    alphaBranch = await createBranch(ctx.server, alpha, { name: 'Alpha Main' });
    betaBranch = await createBranch(ctx.server, beta, { name: 'Beta Main' });
  });

  it('scopes organization reads to the requesting tenant', async () => {
    const alphaList = await api(ctx.server, { token: alpha.token, orgId: alpha.orgId }).get('/branches').expect(200);
    const alphaItems = Array.isArray(alphaList.body) ? alphaList.body : alphaList.body.items;
    expect(alphaItems.map((b: any) => b.id)).toEqual([alphaBranch.id]);

    const betaList = await api(ctx.server, { token: beta.token, orgId: beta.orgId }).get('/branches').expect(200);
    const betaItems = Array.isArray(betaList.body) ? betaList.body : betaList.body.items;
    expect(betaItems.map((b: any) => b.id)).toEqual([betaBranch.id]);
  });

  it('does not allow reading another tenant branch by id', async () => {
    const res = await api(ctx.server, { token: beta.token, orgId: beta.orgId }).get(`/branches/${alphaBranch.id}`);
    expect([403, 404]).toContain(res.status);

    const own = await api(ctx.server, { token: alpha.token, orgId: alpha.orgId }).get(`/branches/${alphaBranch.id}`).expect(200);
    expect(own.body.id).toBe(alphaBranch.id);
  });

  it('rejects using another organization id in the context header', async () => {
    const res = await api(ctx.server, { token: alpha.token, orgId: beta.orgId }).get('/branches').expect(403);
    expect(res.body.code).toBe('ORG_ACCESS_DENIED');
  });

  it('requires an organization context for organization routes', async () => {
    const res = await api(ctx.server, { token: alpha.token }).get('/branches').expect(400);
    expect(res.body.code).toBe('ORG_CONTEXT_REQUIRED');
  });

  it('cannot create a branch inside another tenant', async () => {
    const res = await api(ctx.server, { token: alpha.token, orgId: beta.orgId })
      .post('/branches')
      .send({ name: 'Sneaky Branch', addressLine: '1 Hidden St', city: 'Sonipat', state: 'Haryana' });
    expect(res.status).toBe(403);
    const betaBranches = await api(ctx.server, { token: beta.token, orgId: beta.orgId }).get('/branches').expect(200);
    const items = Array.isArray(betaBranches.body) ? betaBranches.body : betaBranches.body.items;
    expect(items).toHaveLength(1);
  });

  it('enforces row-level security at the database layer for the runtime role', async () => {
    const alphaRows = await ctx.appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org_id', ${alpha.orgId}, true)`;
      return tx.branch.findMany({ select: { id: true, organizationId: true } });
    });
    expect(alphaRows).toHaveLength(1);
    expect(alphaRows[0]).toMatchObject({ id: alphaBranch.id, organizationId: alpha.orgId });

    const crossTenantRead = await ctx.appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org_id', ${beta.orgId}, true)`;
      return tx.branch.findMany({ where: { id: alphaBranch.id } });
    });
    expect(crossTenantRead).toHaveLength(0);

    const noContext = await ctx.appDb.$transaction(async (tx) => tx.branch.findMany());
    expect(noContext).toHaveLength(0);

    const sneakyInsert = await ctx.appDb
      .$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_org_id', ${alpha.orgId}, true)`;
        return tx.branch.create({
          data: {
            organizationId: beta.orgId,
            name: 'RLS Escape',
            addressLine: 'x',
            city: 'x',
            state: 'x',
            country: 'India',
            publicId: `rls-escape-${randomUUID().slice(0, 8)}`,
            operatingHours: [],
          },
        });
      })
      .then(
        () => null,
        (err: unknown) => err,
      );
    expect(sneakyInsert).toBeTruthy();
  });

  it('lets an invited staff member access only their organization and assigned role scope', async () => {
    const staffEmail = `reception-${randomUUID().slice(0, 8)}@example.test`;
    const invite = await api(ctx.server, { token: alpha.token, orgId: alpha.orgId })
      .post('/staff')
      .send({ name: 'Reception Desk', email: staffEmail, role: 'RECEPTIONIST', branchIds: [alphaBranch.id] })
      .expect(201);
    expect(typeof invite.body.devInviteToken).toBe('string');

    const info = await api(ctx.server).get(`/auth/invite/${invite.body.devInviteToken}`).expect(200);
    expect(info.body).toMatchObject({ email: staffEmail, role: 'RECEPTIONIST' });

    const accepted = await api(ctx.server)
      .post('/auth/accept-invite')
      .send({ token: invite.body.devInviteToken, name: 'Reception Desk', password: DEFAULT_PASSWORD })
      .expect(201);
    const staffToken = accepted.body.accessToken as string;

    const ownOrg = await api(ctx.server, { token: staffToken, orgId: alpha.orgId }).get('/branches').expect(200);
    const ownItems = Array.isArray(ownOrg.body) ? ownOrg.body : ownOrg.body.items;
    expect(ownItems.map((b: any) => b.id)).toEqual([alphaBranch.id]);

    const otherOrg = await api(ctx.server, { token: staffToken, orgId: beta.orgId }).get('/branches').expect(403);
    expect(otherOrg.body.code).toBe('ORG_ACCESS_DENIED');

    const manage = await api(ctx.server, { token: staffToken, orgId: alpha.orgId })
      .post('/branches')
      .send({ name: 'Unauthorized', addressLine: 'nope street', city: 'Sonipat', state: 'Haryana' });
    expect(manage.status).toBe(403);
    expect(manage.body.code).toBe('FORBIDDEN');
  });
});
