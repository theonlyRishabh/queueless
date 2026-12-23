import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createPrismaClient, type PrismaClient } from '@queueless/database';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import request from 'supertest';

// The compiled Nest application is imported so that TypeScript decorator metadata
// (required by Nest's DI container) is available at runtime.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { AppModule } = require('../dist/app.module');

export interface TestContext {
  app: INestApplication;
  server: any;
  owner: PrismaClient;
  appDb: PrismaClient;
  close: () => Promise<void>;
}

const PLAN_ROWS = [
  {
    code: 'FREE',
    name: 'Free',
    priceMonthlyInPaise: 0,
    priceYearlyInPaise: 0,
    maxBranches: 1,
    maxStaff: 2,
    maxCounters: 2,
    maxMonthlyTokens: 100,
    sortOrder: 1,
  },
  {
    code: 'STARTER',
    name: 'Starter',
    priceMonthlyInPaise: 49900,
    priceYearlyInPaise: 499000,
    maxBranches: 1,
    maxStaff: 5,
    maxCounters: 3,
    maxMonthlyTokens: 1500,
    sortOrder: 2,
  },
  {
    code: 'PROFESSIONAL',
    name: 'Professional',
    priceMonthlyInPaise: 149900,
    priceYearlyInPaise: 1499000,
    maxBranches: 3,
    maxStaff: 20,
    maxCounters: 10,
    maxMonthlyTokens: 15000,
    sortOrder: 3,
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    priceMonthlyInPaise: 499900,
    priceYearlyInPaise: 4999000,
    maxBranches: 100,
    maxStaff: 500,
    maxCounters: 100,
    maxMonthlyTokens: 1000000,
    sortOrder: 4,
  },
];

export async function createTestApp(): Promise<TestContext> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication(undefined, { rawBody: true, logger: false });
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
  await app.init();

  const owner = createPrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  const appDb = createPrismaClient({ datasourceUrl: process.env.DATABASE_URL });

  return {
    app,
    server: app.getHttpServer(),
    owner,
    appDb,
    close: async () => {
      await app.close();
      await owner.$disconnect();
      await appDb.$disconnect();
    },
  };
}

export async function resetDatabase(owner: PrismaClient): Promise<void> {
  const tables = await owner.$queryRawUnsafe<Array<{ tablename: string }>>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('_prisma_migrations', 'spatial_ref_sys')`,
  );
  if (tables.length > 0) {
    const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
    await owner.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  }
  await owner.subscriptionPlan.createMany({
    data: PLAN_ROWS.map((plan) => ({ ...plan, features: [], isActive: true, isPublic: true })),
  });
}

export interface ApiClient {
  get: (url: string) => request.Test;
  post: (url: string) => request.Test;
  patch: (url: string) => request.Test;
  put: (url: string) => request.Test;
  delete: (url: string) => request.Test;
  del: (url: string) => request.Test;
}

export function api(server: any, opts: { token?: string; orgId?: string } = {}): ApiClient {
  const apply = (req: request.Test): request.Test => {
    if (opts.token) req.set('Authorization', `Bearer ${opts.token}`);
    if (opts.orgId) req.set('X-Organization-Id', opts.orgId);
    return req;
  };
  const base = '/api/v1';
  return {
    get: (url) => apply(request(server).get(`${base}${url}`)),
    post: (url) => apply(request(server).post(`${base}${url}`)),
    patch: (url) => apply(request(server).patch(`${base}${url}`)),
    put: (url) => apply(request(server).put(`${base}${url}`)),
    delete: (url) => apply(request(server).delete(`${base}${url}`)),
    del: (url) => apply(request(server).delete(`${base}${url}`)),
  };
}

export const DEFAULT_PASSWORD = 'DemoPass!234';

export interface RegisteredOwner {
  email: string;
  password: string;
  token: string;
  orgId: string;
  userId: string;
  branchId?: string;
  body: any;
}

export async function registerOwner(
  server: any,
  overrides: Record<string, unknown> = {},
): Promise<RegisteredOwner> {
  const email = (overrides.email as string | undefined) ?? `owner-${randomUUID().slice(0, 8)}@example.test`;
  const password = (overrides.password as string | undefined) ?? DEFAULT_PASSWORD;
  const res = await api(server)
    .post('/auth/register')
    .send({
      accountType: 'business',
      name: 'Test Owner',
      email,
      phone: '+919876543210',
      password,
      businessName: 'Test Clinic',
      businessCategory: 'Clinic',
      ...overrides,
    });
  if (res.status !== 201) {
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const membership = res.body.memberships[0];
  return {
    email,
    password,
    token: res.body.accessToken,
    orgId: membership.organizationId,
    userId: res.body.user.id,
    body: res.body,
  };
}

export async function createBranch(
  server: any,
  owner: RegisteredOwner,
  overrides: Record<string, unknown> = {},
): Promise<any> {
  const res = await api(server, { token: owner.token, orgId: owner.orgId })
    .post('/branches')
    .send({
      name: 'Main Branch',
      addressLine: '12 Market Road',
      city: 'Sonipat',
      state: 'Haryana',
      country: 'India',
      postalCode: '131001',
      phone: '+919876543210',
      ...overrides,
    });
  if (res.status !== 201) {
    throw new Error(`createBranch failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

export async function createService(
  server: any,
  owner: RegisteredOwner,
  branchId: string,
  overrides: Record<string, unknown> = {},
): Promise<any> {
  const res = await api(server, { token: owner.token, orgId: owner.orgId })
    .post('/services')
    .send({
      branchId,
      name: 'General Consultation',
      prefix: 'A',
      avgDurationMinutes: 5,
      ...overrides,
    });
  if (res.status !== 201) {
    throw new Error(`createService failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

export async function createPlatformAdmin(
  owner: PrismaClient,
  email = `root-${randomUUID().slice(0, 8)}@example.test`,
  password = DEFAULT_PASSWORD,
): Promise<{ email: string; password: string; userId: string }> {
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await owner.user.create({
    data: { email, name: 'Platform Root', passwordHash, emailVerifiedAt: new Date() },
  });
  await owner.platformAdmin.create({ data: { userId: user.id } });
  return { email, password, userId: user.id };
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
