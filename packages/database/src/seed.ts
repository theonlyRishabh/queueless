/* eslint-disable no-console */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  ActorType,
  BillingCycle,
  DeliveryStatus,
  DisplayLayout,
  NotificationChannel,
  OrgRole,
  OrganizationStatus,
  PrismaClient,
  QueueStatus,
  SupportPriority,
  SupportStatus,
  SubscriptionStatus,
  TokenSource,
  TokenStatus,
} from '../generated/client';

const prisma = new PrismaClient({
  datasourceUrl: process.env.DIRECT_URL ?? process.env.DATABASE_URL,
});

const DEMO_PASSWORD = process.env.DEMO_OWNER_PASSWORD || 'DemoPass!234';
const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || 'admin@queueless.app';
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || 'SuperAdmin!234';
const TZ = 'Asia/Kolkata';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260101);
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

function istDateString(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')!.value;
  const m = parts.find((p) => p.type === 'month')!.value;
  const day = parts.find((p) => p.type === 'day')!.value;
  return `${y}-${m}-${day}`;
}

function serviceDate(d: Date): Date {
  return new Date(`${istDateString(d)}T00:00:00.000Z`);
}

// 09:30 IST = 04:00 UTC
function istAt(day: Date, hour: number, minute: number): Date {
  const base = new Date(`${istDateString(day)}T00:00:00.000Z`);
  return new Date(base.getTime() + (hour * 60 + minute - 330) * 60_000);
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function tokenNumber(prefix: string, seq: number): string {
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

function minutesAfter(date: Date, minutes: number): Date {
  return new Date(date.getTime() + Math.round(minutes * 60_000));
}

function randKey(): string {
  return randomBytes(18).toString('base64url');
}

// ---------------------------------------------------------------------------
// Static configuration
// ---------------------------------------------------------------------------

const PLANS = [
  {
    code: 'FREE',
    name: 'Free',
    description: 'Try digital queues at a single counter â€” no card required.',
    priceMonthlyInPaise: 0,
    priceYearlyInPaise: 0,
    maxBranches: 1,
    maxStaff: 2,
    maxCounters: 2,
    maxMonthlyTokens: 100,
    sortOrder: 1,
    features: [
      '1 branch',
      'Digital queue & token numbers',
      'QR check-in & live customer tickets',
      'Up to 100 tokens per month',
      'Basic dashboard',
    ],
  },
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'Everything a single-location business needs to ditch the waiting line.',
    priceMonthlyInPaise: 49900,
    priceYearlyInPaise: 499000,
    maxBranches: 1,
    maxStaff: 5,
    maxCounters: 3,
    maxMonthlyTokens: 1500,
    sortOrder: 2,
    features: [
      '1 branch, 3 service counters',
      'Unlimited services & queues',
      'QR check-in posters',
      'Up to 1,500 tokens per month',
      'Waiting-time estimates',
      'Basic analytics & CSV export',
      'Up to 5 staff accounts',
    ],
  },
  {
    code: 'PROFESSIONAL',
    name: 'Professional',
    description: 'For growing clinics and salons operating across multiple locations.',
    priceMonthlyInPaise: 149900,
    priceYearlyInPaise: 1499000,
    maxBranches: 3,
    maxStaff: 20,
    maxCounters: 10,
    maxMonthlyTokens: 15000,
    sortOrder: 3,
    features: [
      'Up to 3 branches',
      'Up to 10 counters & 20 staff',
      'Up to 15,000 tokens per month',
      'Advanced analytics & branch comparison',
      'Digital TV display screens',
      'WhatsApp / SMS / Email notifications',
      'Priority support',
    ],
  },
  {
    code: 'ENTERPRISE',
    name: 'Enterprise',
    description: 'Custom pricing for multi-location groups with dedicated onboarding.',
    priceMonthlyInPaise: 0,
    priceYearlyInPaise: 0,
    maxBranches: 100,
    maxStaff: 500,
    maxCounters: 100,
    maxMonthlyTokens: 1000000,
    sortOrder: 4,
    features: [
      'Unlimited branches under fair use',
      'Advanced roles & permissions',
      'Custom integrations & API access',
      'Dedicated support & onboarding',
      'Enterprise reporting',
      'Custom pricing',
    ],
  },
];

const TEMPLATE_DEFS: Array<{
  key: string;
  channel: NotificationChannel;
  subject?: string;
  body: string;
}> = [
  {
    key: 'TOKEN_CREATED',
    channel: NotificationChannel.WHATSAPP,
    body: 'Hi {{customerName}}, you joined the {{serviceName}} queue at {{branchName}}. Your token is {{tokenNumber}}. Track it live: {{ticketUrl}}',
  },
  {
    key: 'TOKEN_CREATED',
    channel: NotificationChannel.EMAIL,
    subject: 'Your {{organizationName}} token: {{tokenNumber}}',
    body: 'Hi {{customerName}},\n\nYou have joined the {{serviceName}} queue at {{branchName}}.\nToken: {{tokenNumber}}\nPeople ahead: {{peopleAhead}}\nEstimated wait: {{etaRange}}\n\nTrack your token live: {{ticketUrl}}\n\nâ€” {{organizationName}} via QueueLess',
  },
  {
    key: 'TOKEN_CREATED',
    channel: NotificationChannel.SMS,
    body: 'Hi {{customerName}}, your {{serviceName}} token at {{branchName}} is {{tokenNumber}}. Track: {{ticketUrl}}',
  },
  {
    key: 'TURN_APPROACHING',
    channel: NotificationChannel.WHATSAPP,
    body: 'Hi {{customerName}}, you are almost up! Token {{tokenNumber}} for {{serviceName}} at {{branchName}} â€” only {{peopleAhead}} ahead of you. Please head to the waiting area.',
  },
  {
    key: 'TURN_APPROACHING',
    channel: NotificationChannel.SMS,
    body: 'Hi {{customerName}}, your token {{tokenNumber}} is almost up at {{branchName}}. Please head to the waiting area.',
  },
  {
    key: 'TURN_CALLED',
    channel: NotificationChannel.WHATSAPP,
    body: 'Hi {{customerName}}, it is your turn! Token {{tokenNumber}} â€” please proceed to {{counterName}} at {{branchName}} for {{serviceName}}.',
  },
  {
    key: 'TURN_CALLED',
    channel: NotificationChannel.EMAIL,
    subject: 'It is your turn â€” token {{tokenNumber}}',
    body: 'Hi {{customerName}},\n\nToken {{tokenNumber}} has been called. Please proceed to {{counterName}} at {{branchName}}.\n\nâ€” {{organizationName}} via QueueLess',
  },
  {
    key: 'TURN_CALLED',
    channel: NotificationChannel.SMS,
    body: 'Hi {{customerName}}, it is your turn! Token {{tokenNumber}} â€” proceed to {{counterName}} at {{branchName}}.',
  },
  {
    key: 'QUEUE_PAUSED',
    channel: NotificationChannel.WHATSAPP,
    body: 'Hi {{customerName}}, the {{serviceName}} queue at {{branchName}} is temporarily paused. Your token {{tokenNumber}} stays in place â€” we will notify you when service resumes.',
  },
  {
    key: 'QUEUE_CLOSED',
    channel: NotificationChannel.WHATSAPP,
    body: 'Hi {{customerName}}, the {{serviceName}} queue at {{branchName}} is now closed for today. Your token {{tokenNumber}} could not be served. Please contact the front desk for help.',
  },
  {
    key: 'TOKEN_CANCELLED',
    channel: NotificationChannel.EMAIL,
    subject: 'Your token {{tokenNumber}} was cancelled',
    body: 'Hi {{customerName}},\n\nYour token {{tokenNumber}} for {{serviceName}} at {{branchName}} has been cancelled.\n\nâ€” {{organizationName}} via QueueLess',
  },
];

const DEFAULT_NOTIFICATION_PREFS = {
  TOKEN_CREATED: ['WHATSAPP'],
  TURN_APPROACHING: ['WHATSAPP'],
  TURN_CALLED: ['WHATSAPP'],
  QUEUE_PAUSED: [],
  QUEUE_CLOSED: [],
  TOKEN_CANCELLED: [],
};

function orgSettings(brandColor: string, tagline: string) {
  return {
    brandColor,
    tagline,
    allowGuestJoin: true,
    requirePhone: true,
    notifications: DEFAULT_NOTIFICATION_PREFS,
    display: { showNextCount: 5, audioEnabled: true, theme: 'dark' },
  };
}

// ---------------------------------------------------------------------------
// Wipe
// ---------------------------------------------------------------------------

async function wipe() {
  await prisma.$transaction([
    prisma.outboxEvent.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.notificationTemplate.deleteMany(),
    prisma.queueEvent.deleteMany(),
    prisma.notificationDelivery.deleteMany(),
    prisma.queueToken.deleteMany(),
    prisma.queueSession.deleteMany(),
    prisma.dailyTokenCounter.deleteMany(),
    prisma.idempotencyKey.deleteMany(),
    prisma.displayDevice.deleteMany(),
    prisma.appointment.deleteMany(),
    prisma.customerConsent.deleteMany(),
    prisma.customerProfile.deleteMany(),
    prisma.operatingHours.deleteMany(),
    prisma.counterService.deleteMany(),
    prisma.counterAssignment.deleteMany(),
    prisma.staffAssignment.deleteMany(),
    prisma.queue.deleteMany(),
    prisma.service.deleteMany(),
    prisma.counter.deleteMany(),
    prisma.branch.deleteMany(),
    prisma.supportMessage.deleteMany(),
    prisma.supportTicket.deleteMany(),
    prisma.auditLog.deleteMany(),
    prisma.payment.deleteMany(),
    prisma.subscription.deleteMany(),
    prisma.organizationMembership.deleteMany(),
    prisma.organization.deleteMany(),
    prisma.contactInquiry.deleteMany(),
    prisma.platformSetting.deleteMany(),
    prisma.passwordResetToken.deleteMany(),
    prisma.emailVerificationToken.deleteMany(),
    prisma.session.deleteMany(),
    prisma.platformAdmin.deleteMany(),
    prisma.subscriptionPlan.deleteMany(),
    prisma.user.deleteMany(),
  ]);
}

// ---------------------------------------------------------------------------
// Users / org helpers
// ---------------------------------------------------------------------------

async function createUser(name: string, email: string, password: string, phone?: string, verified = true) {
  const passwordHash = await bcrypt.hash(password, 10);
  return prisma.user.create({
    data: {
      name,
      email: email.toLowerCase(),
      phone,
      passwordHash,
      emailVerifiedAt: verified ? new Date() : null,
    },
  });
}

interface SeedOrganizationInput {
  name: string;
  slug: string;
  category: string;
  description: string;
  brandColor: string;
  tagline: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  addressLine: string;
  postalCode: string;
  logoUrl?: string;
}

async function createOrganization(input: SeedOrganizationInput, ownerId: string) {
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 30 * 86_400_000);
  const org = await prisma.organization.create({
    data: {
      name: input.name,
      slug: input.slug,
      category: input.category,
      description: input.description,
      logoUrl: input.logoUrl ?? null,
      email: input.email,
      phone: input.phone,
      addressLine: input.addressLine,
      city: input.city,
      state: input.state,
      country: 'India',
      postalCode: input.postalCode,
      timezone: TZ,
      currency: 'INR',
      status: OrganizationStatus.ACTIVE,
      settings: orgSettings(input.brandColor, input.tagline),
      demoMode: true,
      onboardingStep: 9,
      onboardingCompletedAt: now,
      createdById: ownerId,
    },
  });

  const plan = await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: 'PROFESSIONAL' } });
  await prisma.subscription.create({
    data: {
      organizationId: org.id,
      planId: plan.id,
      status: SubscriptionStatus.ACTIVE,
      billingCycle: BillingCycle.MONTHLY,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    },
  });

  await prisma.notificationTemplate.createMany({
    data: TEMPLATE_DEFS.map((t) => ({
      organizationId: org.id,
      key: t.key,
      channel: t.channel,
      subject: t.subject ?? null,
      body: t.body,
    })),
  });

  return org;
}

async function createMembership(
  orgId: string,
  userId: string,
  role: OrgRole,
  title: string,
  branchIds: string[],
  counterIds: string[] = [],
) {
  const membership = await prisma.organizationMembership.create({
    data: {
      organizationId: orgId,
      userId,
      role,
      status: 'ACTIVE',
      title,
    },
  });
  if (branchIds.length) {
    await prisma.staffAssignment.createMany({
      data: branchIds.map((branchId) => ({ organizationId: orgId, membershipId: membership.id, branchId })),
    });
  }
  if (counterIds.length) {
    await prisma.counterAssignment.createMany({
      data: counterIds.map((counterId) => ({ organizationId: orgId, membershipId: membership.id, counterId })),
    });
  }
  return membership;
}

async function createBranch(
  orgId: string,
  data: {
    name: string;
    code: string;
    addressLine: string;
    city: string;
    state: string;
    postalCode: string;
    phone: string;
    publicId: string;
  },
) {
  const branch = await prisma.branch.create({
    data: {
      organizationId: orgId,
      name: data.name,
      code: data.code,
      addressLine: data.addressLine,
      city: data.city,
      state: data.state,
      country: 'India',
      postalCode: data.postalCode,
      phone: data.phone,
      timezone: TZ,
      publicId: data.publicId,
      isActive: true,
    },
  });
  await prisma.operatingHours.createMany({
    data: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      organizationId: orgId,
      branchId: branch.id,
      dayOfWeek: day,
      openTime: '09:00',
      closeTime: '18:00',
      isClosed: day === 0,
    })),
  });
  return branch;
}

async function createServiceWithQueue(
  orgId: string,
  branchId: string,
  data: { name: string; description: string; prefix: string; avgDurationMinutes: number; publicId: string; color: string; priorityEnabled?: boolean },
) {
  const service = await prisma.service.create({
    data: {
      organizationId: orgId,
      branchId,
      name: data.name,
      description: data.description,
      prefix: data.prefix,
      avgDurationMinutes: data.avgDurationMinutes,
      priorityEnabled: data.priorityEnabled ?? false,
      color: data.color,
      isActive: true,
    },
  });
  const queue = await prisma.queue.create({
    data: {
      organizationId: orgId,
      branchId,
      serviceId: service.id,
      name: `${data.name} Queue`,
      publicId: data.publicId,
      prefix: data.prefix,
      status: QueueStatus.OPEN,
      priorityPolicy: data.priorityEnabled ? 'PRIORITY' : 'FCFS',
    },
  });
  return { service, queue };
}

// ---------------------------------------------------------------------------
// Token seeding
// ---------------------------------------------------------------------------

interface TokenSeedSpec {
  orgId: string;
  branchId: string;
  queueId: string;
  serviceId: string;
  prefix: string;
  date: Date;
  sequence: number;
  status: TokenStatus;
  joinedAt: Date;
  calledAt?: Date | null;
  servingStartedAt?: Date | null;
  completedAt?: Date | null;
  skippedAt?: Date | null;
  cancelledAt?: Date | null;
  noShowAt?: Date | null;
  counterId?: string | null;
  priority?: number;
  priorityReason?: string | null;
  source?: TokenSource;
  customerName: string;
  customerPhone: string;
  isDemo: boolean;
  actualServiceSeconds?: number | null;
}

const FIRST_NAMES = ['Aarav', 'Vivaan', 'Aditya', 'Diya', 'Ananya', 'Ishaan', 'Kabir', 'Meera', 'Riya', 'Arjun', 'Saanvi', 'Rohan', 'Priya', 'Kavya', 'Nikhil', 'Simran', 'Rahul', 'Pooja', 'Manish', 'Neha', 'Amit', 'Sneha', 'Vikram', 'Anjali'];
const LAST_NAMES = ['Sharma', 'Verma', 'Gupta', 'Malhotra', 'Singh', 'Khan', 'Patel', 'Reddy', 'Nair', 'Iyer', 'Bansal', 'Chopra', 'Jain', 'Mittal', 'Kaur', 'Yadav'];

function randomName(): string {
  return `${FIRST_NAMES[randInt(0, FIRST_NAMES.length - 1)]} ${LAST_NAMES[randInt(0, LAST_NAMES.length - 1)]}`;
}

function randomPhone(): string {
  return `98${String(randInt(10000000, 99999999))}`;
}

function buildToken(spec: TokenSeedSpec) {
  const publicId = `dem_${randomBytes(9).toString('base64url')}`;
  const key = randKey();
  return {
    id: randomUUID(),
    organizationId: spec.orgId,
    branchId: spec.branchId,
    queueId: spec.queueId,
    serviceId: spec.serviceId,
    serviceDate: spec.date,
    sequence: spec.sequence,
    tokenNumber: tokenNumber(spec.prefix, spec.sequence),
    publicId,
    accessKeyHash: sha256(key),
    customerName: spec.customerName,
    customerPhone: spec.customerPhone,
    status: spec.status,
    source: spec.source ?? TokenSource.QR,
    isDemo: spec.isDemo,
    priority: spec.priority ?? 0,
    priorityReason: spec.priorityReason ?? null,
    joinedAt: spec.joinedAt,
    calledAt: spec.calledAt ?? null,
    servingStartedAt: spec.servingStartedAt ?? null,
    completedAt: spec.completedAt ?? null,
    skippedAt: spec.skippedAt ?? null,
    cancelledAt: spec.cancelledAt ?? null,
    noShowAt: spec.noShowAt ?? null,
    cancelledBy: spec.cancelledAt ? 'CUSTOMER' : null,
    counterId: spec.counterId ?? null,
    actualServiceSeconds: spec.actualServiceSeconds ?? null,
    createdAt: spec.joinedAt,
  };
}

/** Historical completed tokens across previous days for realistic analytics. */
async function seedHistory(params: {
  orgId: string;
  branchId: string;
  queueId: string;
  serviceId: string;
  prefix: string;
  avgDuration: number;
  counterIds: string[];
  days: number;
  dailyMin: number;
  dailyMax: number;
  isDemo: boolean;
}) {
  const rows: ReturnType<typeof buildToken>[] = [];
  const today = serviceDate(new Date());
  for (let dayOffset = 1; dayOffset <= params.days; dayOffset++) {
    const day = new Date(today.getTime() - dayOffset * 86_400_000);
    const dow = day.getUTCDay();
    if (dow === 0) continue; // Sunday closed
    const count = randInt(params.dailyMin, params.dailyMax);
    let seq = 0;
    let cursor = istAt(day, 9, 30 + randInt(0, 15));
    for (let i = 0; i < count; i++) {
      seq += 1;
      const joinedAt = new Date(cursor.getTime() + randInt(0, 4) * 60_000);
      const waitMinutes = Math.max(2, Math.round(randInt(6, 34)));
      const calledAt = minutesAfter(joinedAt, waitMinutes);
      const servingStartedAt = minutesAfter(calledAt, randInt(1, 3));
      const serviceMinutes = Math.max(3, Math.round(params.avgDuration * (0.65 + rand() * 0.75)));
      const completedAt = minutesAfter(servingStartedAt, serviceMinutes);
      const roll = rand();
      const isNoShow = roll > 0.94 && roll <= 0.975;
      const isCancelled = roll > 0.975;
      const counterId = params.counterIds.length ? params.counterIds[i % params.counterIds.length] : null;
      rows.push(
        buildToken({
          orgId: params.orgId,
          branchId: params.branchId,
          queueId: params.queueId,
          serviceId: params.serviceId,
          prefix: params.prefix,
          date: day,
          sequence: seq,
          status: isNoShow ? TokenStatus.NO_SHOW : isCancelled ? TokenStatus.CANCELLED : TokenStatus.COMPLETED,
          joinedAt,
          calledAt: isCancelled ? null : calledAt,
          servingStartedAt: isCancelled || isNoShow ? null : servingStartedAt,
          completedAt: isCancelled || isNoShow ? null : completedAt,
          noShowAt: isNoShow ? minutesAfter(calledAt, 5) : null,
          cancelledAt: isCancelled ? minutesAfter(joinedAt, randInt(2, 8)) : null,
          counterId: isCancelled ? null : counterId,
          customerName: randomName(),
          customerPhone: randomPhone(),
          isDemo: params.isDemo,
          actualServiceSeconds: isCancelled || isNoShow ? null : serviceMinutes * 60,
        }),
      );
      cursor = minutesAfter(cursor, randInt(3, 9));
    }
    await prisma.dailyTokenCounter.create({
      data: {
        organizationId: params.orgId,
        branchId: params.branchId,
        queueId: params.queueId,
        serviceDate: day,
        lastSequence: seq,
      },
    });
  }
  for (let i = 0; i < rows.length; i += 200) {
    await prisma.queueToken.createMany({ data: rows.slice(i, i + 200) });
  }
  return rows.length;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log('Seeding QueueLess databaseâ€¦');
  await wipe();

  // Plans
  for (const plan of PLANS) {
    await prisma.subscriptionPlan.create({ data: plan });
  }
  console.log('âœ“ Subscription plans');

  // Platform settings
  await prisma.platformSetting.createMany({
    data: [
      { key: 'platform_name', value: 'QueueLess' },
      { key: 'support_email', value: 'support@queueless.app' },
      { key: 'support_phone', value: '+91 88000 12345' },
      { key: 'trial_days', value: 14 },
    ],
  });

  // Super admin (dev only)
  const superAdmin = await createUser('QueueLess Admin', SUPER_ADMIN_EMAIL, SUPER_ADMIN_PASSWORD, '9000000000');
  await prisma.platformAdmin.create({ data: { userId: superAdmin.id } });
  console.log('âœ“ Platform administrator');

  // =========================================================================
  // Organization 1: City Care Clinic (demo workspace, rich data)
  // =========================================================================
  const owner1 = await createUser('Dr. Ananya Sharma', 'owner@citycare.dev', DEMO_PASSWORD, '9810010001');
  const cityCare = await createOrganization(
    {
      name: 'City Care Clinic',
      slug: 'city-care-clinic',
      category: 'Clinic & Healthcare',
      description: 'Multi-speciality family clinic with general medicine, dental and follow-up care.',
      brandColor: '#635BFF',
      tagline: 'Care without the wait.',
      city: 'Sonipat',
      state: 'Haryana',
      phone: '+91 130 2200 100',
      email: 'hello@citycare.dev',
      addressLine: 'Plot 12, Model Town',
      postalCode: '131001',
    },
    owner1.id,
  );

  const sonipat = await createBranch(cityCare.id, {
    name: 'Sonipat â€” Model Town',
    code: 'SNP',
    addressLine: 'Plot 12, Model Town',
    city: 'Sonipat',
    state: 'Haryana',
    postalCode: '131001',
    phone: '+91 130 2200 100',
    publicId: 'citycare-sonipat',
  });
  const rohtak = await createBranch(cityCare.id, {
    name: 'Rohtak â€” Civil Lines',
    code: 'RTK',
    addressLine: '2nd Floor, Ashoka Plaza, Civil Lines',
    city: 'Rohtak',
    state: 'Haryana',
    postalCode: '124001',
    phone: '+91 1262 250 100',
    publicId: 'citycare-rohtak',
  });

  const general = await createServiceWithQueue(cityCare.id, sonipat.id, {
    name: 'General Consultation',
    description: 'OPD consultation with a general physician.',
    prefix: 'Q',
    avgDurationMinutes: 10,
    publicId: 'citycare-sonipat-general',
    color: '#635BFF',
    priorityEnabled: true,
  });
  const dental = await createServiceWithQueue(cityCare.id, sonipat.id, {
    name: 'Dental Consultation',
    description: 'Check-up, scaling and dental consultation.',
    prefix: 'D',
    avgDurationMinutes: 20,
    publicId: 'citycare-sonipat-dental',
    color: '#14B8A6',
  });
  const followUp = await createServiceWithQueue(cityCare.id, sonipat.id, {
    name: 'Follow-up Consultation',
    description: 'Quick review for returning patients.',
    prefix: 'F',
    avgDurationMinutes: 8,
    publicId: 'citycare-sonipat-followup',
    color: '#F59E0B',
  });
  const rohtakGeneral = await createServiceWithQueue(cityCare.id, rohtak.id, {
    name: 'General Consultation',
    description: 'OPD consultation with a general physician.',
    prefix: 'Q',
    avgDurationMinutes: 10,
    publicId: 'citycare-rohtak-general',
    color: '#635BFF',
    priorityEnabled: true,
  });
  const rohtakDental = await createServiceWithQueue(cityCare.id, rohtak.id, {
    name: 'Dental Consultation',
    description: 'Check-up, scaling and dental consultation.',
    prefix: 'D',
    avgDurationMinutes: 20,
    publicId: 'citycare-rohtak-dental',
    color: '#14B8A6',
  });

  const counter1 = await prisma.counter.create({
    data: { organizationId: cityCare.id, branchId: sonipat.id, name: 'Counter 01', description: 'General & follow-up OPD' },
  });
  const counter2 = await prisma.counter.create({
    data: { organizationId: cityCare.id, branchId: sonipat.id, name: 'Counter 02', description: 'Dental suite' },
  });
  const rohtakCounter = await prisma.counter.create({
    data: { organizationId: cityCare.id, branchId: rohtak.id, name: 'Counter 01', description: 'General OPD' },
  });
  await prisma.counterService.createMany({
    data: [
      { organizationId: cityCare.id, counterId: counter1.id, serviceId: general.service.id },
      { organizationId: cityCare.id, counterId: counter1.id, serviceId: followUp.service.id },
      { organizationId: cityCare.id, counterId: counter2.id, serviceId: dental.service.id },
      { organizationId: cityCare.id, counterId: rohtakCounter.id, serviceId: rohtakGeneral.service.id },
      { organizationId: cityCare.id, counterId: rohtakCounter.id, serviceId: rohtakDental.service.id },
    ],
  });

  const manager1 = await createUser('Rohit Verma', 'manager@citycare.dev', DEMO_PASSWORD, '9810010002');
  const reception1 = await createUser('Neha Gupta', 'reception@citycare.dev', DEMO_PASSWORD, '9810010003');
  const doctor1 = await createUser('Dr. Arjun Mehta', 'doctor@citycare.dev', DEMO_PASSWORD, '9810010004');
  const dentist1 = await createUser('Dr. Sneha Kapoor', 'dentist@citycare.dev', DEMO_PASSWORD, '9810010005');
  await createMembership(cityCare.id, owner1.id, OrgRole.OWNER, 'Owner', [sonipat.id, rohtak.id]);
  await createMembership(cityCare.id, manager1.id, OrgRole.BRANCH_MANAGER, 'Branch Manager', [sonipat.id]);
  await createMembership(cityCare.id, reception1.id, OrgRole.RECEPTIONIST, 'Front Desk', [sonipat.id]);
  await createMembership(cityCare.id, doctor1.id, OrgRole.SERVICE_STAFF, 'General Physician', [sonipat.id], [counter1.id]);
  await createMembership(cityCare.id, dentist1.id, OrgRole.SERVICE_STAFF, 'Dental Surgeon', [sonipat.id], [counter2.id]);

  const display = await prisma.displayDevice.create({
    data: {
      organizationId: cityCare.id,
      branchId: sonipat.id,
      queueId: general.queue.id,
      name: 'Reception TV â€” General OPD',
      publicDisplayId: 'citycare-sonipat-display',
      layout: DisplayLayout.CLASSIC,
      theme: 'dark',
      showNextCount: 5,
      audioEnabled: true,
    },
  });

  // Notification templates / sessions count
  void display;

  // --- History for analytics (last 14 days) ---
  let historyCount = 0;
  historyCount += await seedHistory({
    orgId: cityCare.id, branchId: sonipat.id, queueId: general.queue.id, serviceId: general.service.id,
    prefix: 'Q', avgDuration: 10, counterIds: [counter1.id], days: 14, dailyMin: 13, dailyMax: 21, isDemo: true,
  });
  historyCount += await seedHistory({
    orgId: cityCare.id, branchId: sonipat.id, queueId: dental.queue.id, serviceId: dental.service.id,
    prefix: 'D', avgDuration: 20, counterIds: [counter2.id], days: 14, dailyMin: 5, dailyMax: 9, isDemo: true,
  });
  historyCount += await seedHistory({
    orgId: cityCare.id, branchId: sonipat.id, queueId: followUp.queue.id, serviceId: followUp.service.id,
    prefix: 'F', avgDuration: 8, counterIds: [counter1.id], days: 14, dailyMin: 4, dailyMax: 8, isDemo: true,
  });
  historyCount += await seedHistory({
    orgId: cityCare.id, branchId: rohtak.id, queueId: rohtakGeneral.queue.id, serviceId: rohtakGeneral.service.id,
    prefix: 'Q', avgDuration: 10, counterIds: [rohtakCounter.id], days: 14, dailyMin: 8, dailyMax: 14, isDemo: true,
  });
  historyCount += await seedHistory({
    orgId: cityCare.id, branchId: rohtak.id, queueId: rohtakDental.queue.id, serviceId: rohtakDental.service.id,
    prefix: 'D', avgDuration: 20, counterIds: [rohtakCounter.id], days: 14, dailyMin: 3, dailyMax: 6, isDemo: true,
  });
  console.log(`âœ“ ${historyCount} historical tokens`);

  // --- Today's live board (Sonipat General) ---
  const now = new Date();
  const today = serviceDate(now);
  const liveTokens: Array<Parameters<typeof buildToken>[0]> = [];
  const mk = (seq: number, status: TokenStatus, joinedMinAgo: number, extra: Partial<TokenSeedSpec> = {}) => {
    const joinedAt = new Date(now.getTime() - joinedMinAgo * 60_000);
    const spec: TokenSeedSpec = {
      orgId: cityCare.id,
      branchId: sonipat.id,
      queueId: general.queue.id,
      serviceId: general.service.id,
      prefix: 'Q',
      date: today,
      sequence: seq,
      status,
      joinedAt,
      customerName: randomName(),
      customerPhone: randomPhone(),
      isDemo: true,
      ...extra,
    };
    return spec;
  };
  // Completed
  liveTokens.push(mk(1, TokenStatus.COMPLETED, 110, { calledAt: new Date(now.getTime() - 96 * 60_000), servingStartedAt: new Date(now.getTime() - 94 * 60_000), completedAt: new Date(now.getTime() - 84 * 60_000), counterId: counter1.id, actualServiceSeconds: 600 }));
  liveTokens.push(mk(2, TokenStatus.COMPLETED, 98, { calledAt: new Date(now.getTime() - 82 * 60_000), servingStartedAt: new Date(now.getTime() - 80 * 60_000), completedAt: new Date(now.getTime() - 71 * 60_000), counterId: counter1.id, actualServiceSeconds: 540 }));
  liveTokens.push(mk(3, TokenStatus.NO_SHOW, 88, { calledAt: new Date(now.getTime() - 70 * 60_000), noShowAt: new Date(now.getTime() - 64 * 60_000) }));
  liveTokens.push(mk(4, TokenStatus.COMPLETED, 80, { calledAt: new Date(now.getTime() - 62 * 60_000), servingStartedAt: new Date(now.getTime() - 60 * 60_000), completedAt: new Date(now.getTime() - 49 * 60_000), counterId: counter1.id, actualServiceSeconds: 660 }));
  liveTokens.push(mk(5, TokenStatus.CANCELLED, 75, { cancelledAt: new Date(now.getTime() - 70 * 60_000) }));
  // Currently serving
  liveTokens.push(mk(6, TokenStatus.SERVING, 46, { calledAt: new Date(now.getTime() - 6 * 60_000), servingStartedAt: new Date(now.getTime() - 4 * 60_000), counterId: counter1.id, customerName: 'Ritu Bansal' }));
  // Called (waiting to be attended)
  liveTokens.push(mk(7, TokenStatus.CALLED, 38, { calledAt: new Date(now.getTime() - 1 * 60_000), counterId: counter1.id, customerName: 'Manoj Kumar' }));
  // Skipped
  liveTokens.push(mk(8, TokenStatus.SKIPPED, 34, { calledAt: new Date(now.getTime() - 12 * 60_000), skippedAt: new Date(now.getTime() - 9 * 60_000) }));
  // Waiting queue
  liveTokens.push(mk(9, TokenStatus.WAITING, 30, { customerName: 'Priya Malhotra' }));
  liveTokens.push(mk(10, TokenStatus.WAITING, 26, { customerName: 'Suresh Yadav', priority: 10, priorityReason: 'Senior citizen' }));
  liveTokens.push(mk(11, TokenStatus.WAITING, 22, { customerName: 'Kavya Iyer' }));
  liveTokens.push(mk(12, TokenStatus.WAITING, 17, { customerName: 'Aarav Jain', source: TokenSource.WALK_IN }));
  liveTokens.push(mk(13, TokenStatus.WAITING, 12, { customerName: 'Simran Kaur' }));
  liveTokens.push(mk(14, TokenStatus.WAITING, 6, { customerName: 'Nikhil Chopra' }));
  liveTokens.push(mk(15, TokenStatus.WAITING, 2, { customerName: 'Meera Reddy' }));

  // Sonipat Dental today
  const dentalMk = (seq: number, status: TokenStatus, joinedMinAgo: number, extra: Partial<TokenSeedSpec> = {}): TokenSeedSpec => ({
    orgId: cityCare.id, branchId: sonipat.id, queueId: dental.queue.id, serviceId: dental.service.id, prefix: 'D', date: today, sequence: seq,
    status, joinedAt: new Date(now.getTime() - joinedMinAgo * 60_000), customerName: randomName(), customerPhone: randomPhone(), isDemo: true, ...extra,
  });
  liveTokens.push(dentalMk(1, TokenStatus.COMPLETED, 90, { calledAt: new Date(now.getTime() - 75 * 60_000), servingStartedAt: new Date(now.getTime() - 73 * 60_000), completedAt: new Date(now.getTime() - 52 * 60_000), counterId: counter2.id, actualServiceSeconds: 1260 }));
  liveTokens.push(dentalMk(2, TokenStatus.SERVING, 40, { calledAt: new Date(now.getTime() - 8 * 60_000), servingStartedAt: new Date(now.getTime() - 6 * 60_000), counterId: counter2.id }));
  liveTokens.push(dentalMk(3, TokenStatus.WAITING, 20));
  liveTokens.push(dentalMk(4, TokenStatus.WAITING, 7));

  // Rohtak General today
  const rtMk = (seq: number, status: TokenStatus, joinedMinAgo: number, extra: Partial<TokenSeedSpec> = {}): TokenSeedSpec => ({
    orgId: cityCare.id, branchId: rohtak.id, queueId: rohtakGeneral.queue.id, serviceId: rohtakGeneral.service.id, prefix: 'Q', date: today, sequence: seq,
    status, joinedAt: new Date(now.getTime() - joinedMinAgo * 60_000), customerName: randomName(), customerPhone: randomPhone(), isDemo: true, ...extra,
  });
  liveTokens.push(rtMk(1, TokenStatus.COMPLETED, 84, { calledAt: new Date(now.getTime() - 70 * 60_000), servingStartedAt: new Date(now.getTime() - 68 * 60_000), completedAt: new Date(now.getTime() - 59 * 60_000), counterId: rohtakCounter.id, actualServiceSeconds: 540 }));
  liveTokens.push(rtMk(2, TokenStatus.SERVING, 30, { calledAt: new Date(now.getTime() - 5 * 60_000), servingStartedAt: new Date(now.getTime() - 3 * 60_000), counterId: rohtakCounter.id }));
  liveTokens.push(rtMk(3, TokenStatus.WAITING, 18));
  liveTokens.push(rtMk(4, TokenStatus.WAITING, 11));
  liveTokens.push(rtMk(5, TokenStatus.WAITING, 4));

  const built = liveTokens.map(buildToken);
  await prisma.queueToken.createMany({ data: built });

  // Daily counters for today
  await prisma.dailyTokenCounter.createMany({
    data: [
      { organizationId: cityCare.id, branchId: sonipat.id, queueId: general.queue.id, serviceDate: today, lastSequence: 15 },
      { organizationId: cityCare.id, branchId: sonipat.id, queueId: dental.queue.id, serviceDate: today, lastSequence: 4 },
      { organizationId: cityCare.id, branchId: rohtak.id, queueId: rohtakGeneral.queue.id, serviceDate: today, lastSequence: 5 },
    ],
  });

  // Queue sessions for today
  await prisma.queueSession.createMany({
    data: [
      { organizationId: cityCare.id, branchId: sonipat.id, queueId: general.queue.id, serviceDate: today, status: QueueStatus.OPEN, openedAt: istAt(today, 9, 0) },
      { organizationId: cityCare.id, branchId: sonipat.id, queueId: dental.queue.id, serviceDate: today, status: QueueStatus.OPEN, openedAt: istAt(today, 9, 0) },
      { organizationId: cityCare.id, branchId: rohtak.id, queueId: rohtakGeneral.queue.id, serviceDate: today, status: QueueStatus.OPEN, openedAt: istAt(today, 9, 0) },
    ],
  });

  // Events for today's live tokens (append-only history)
  const events: Array<{
    organizationId: string; branchId: string; queueId: string; tokenId: string; type: string;
    actorType: ActorType; actorId?: string; actorName?: string; metadata: { tokenNumber: string }; createdAt: Date;
  }> = [];
  const byToken = new Map(built.map((t) => [t.tokenNumber + ':' + t.queueId, t]));
  for (const spec of liveTokens) {
    const t = byToken.get(tokenNumber(spec.prefix, spec.sequence) + ':' + spec.queueId);
    if (!t) continue;
    events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'TOKEN_CREATED', actorType: ActorType.CUSTOMER, actorName: t.customerName, metadata: { tokenNumber: t.tokenNumber }, createdAt: t.joinedAt });
    if (spec.calledAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'TOKEN_CALLED', actorType: ActorType.USER, actorName: 'Neha Gupta', metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.calledAt });
    if (spec.servingStartedAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'SERVICE_STARTED', actorType: ActorType.USER, actorName: 'Dr. Arjun Mehta', metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.servingStartedAt });
    if (spec.completedAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'SERVICE_COMPLETED', actorType: ActorType.USER, actorName: 'Dr. Arjun Mehta', metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.completedAt });
    if (spec.cancelledAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'TOKEN_CANCELLED', actorType: ActorType.CUSTOMER, actorName: t.customerName, metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.cancelledAt });
    if (spec.skippedAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'TOKEN_SKIPPED', actorType: ActorType.USER, actorName: 'Neha Gupta', metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.skippedAt });
    if (spec.noShowAt) events.push({ organizationId: t.organizationId, branchId: t.branchId, queueId: t.queueId, tokenId: t.id, type: 'TOKEN_NO_SHOW', actorType: ActorType.USER, actorName: 'Neha Gupta', metadata: { tokenNumber: t.tokenNumber }, createdAt: spec.noShowAt });
  }
  await prisma.queueEvent.createMany({ data: events });

  // Customer profiles (org directory) for a few visitors
  const profilePhones = built.slice(0, 6).map((t) => ({ name: t.customerName, phone: t.customerPhone! }));
  await prisma.customerProfile.createMany({
    data: profilePhones.map((p, i) => ({
      organizationId: cityCare.id,
      name: p.name,
      phone: p.phone,
      totalVisits: i + 1,
      lastVisitAt: new Date(now.getTime() - i * 3 * 86_400_000),
    })),
    skipDuplicates: true,
  });

  // Support ticket + inquiry
  const ticket = await prisma.supportTicket.create({
    data: {
      organizationId: cityCare.id,
      ticketNumber: 'SUP-1001',
      createdById: owner1.id,
      subject: 'QR poster for the new Sonipat reception desk',
      description: 'We want to print an A3 QR poster for General Consultation. Can we add our logo to the poster?',
      priority: SupportPriority.MEDIUM,
      status: SupportStatus.OPEN,
    },
  });
  await prisma.supportMessage.create({
    data: {
      organizationId: cityCare.id,
      ticketId: ticket.id,
      authorId: owner1.id,
      authorName: 'Dr. Ananya Sharma',
      isStaff: false,
      body: 'We want to print an A3 QR poster for General Consultation. Can we add our logo to the poster?',
    },
  });
  await prisma.contactInquiry.createMany({
    data: [
      { name: 'Vikram Singh', email: 'vikram@smileworks.in', phone: '9876500011', businessName: 'SmileWorks Dental', message: 'We run two dental clinics in Gurugram and would like a demo for multi-branch queues.', source: 'SALES' },
    ],
  });

  // =========================================================================
  // Organization 2: Style Studio Salon
  // =========================================================================
  const owner2 = await createUser('Karan Malhotra', 'owner@stylestudio.dev', DEMO_PASSWORD, '9820020001');
  const salon = await createOrganization(
    {
      name: 'Style Studio Salon',
      slug: 'style-studio-salon',
      category: 'Salon & Beauty',
      description: 'Unisex salon for haircuts, beard styling and grooming.',
      brandColor: '#14B8A6',
      tagline: 'Walk in. Glow out.',
      city: 'Panipat',
      state: 'Haryana',
      phone: '+91 180 2650 200',
      email: 'hello@stylestudio.dev',
      addressLine: 'Shop 4, Grand Trunk Road',
      postalCode: '132103',
    },
    owner2.id,
  );
  const salonBranch = await createBranch(salon.id, {
    name: 'Panipat â€” GT Road',
    code: 'PNP',
    addressLine: 'Shop 4, Grand Trunk Road',
    city: 'Panipat',
    state: 'Haryana',
    postalCode: '132103',
    phone: '+91 180 2650 200',
    publicId: 'stylestudio-panipat',
  });
  const haircut = await createServiceWithQueue(salon.id, salonBranch.id, {
    name: 'Haircut & Styling',
    description: 'Consultation, haircut and blow-dry.',
    prefix: 'H',
    avgDurationMinutes: 25,
    publicId: 'stylestudio-panipat-haircut',
    color: '#635BFF',
  });
  const beard = await createServiceWithQueue(salon.id, salonBranch.id, {
    name: 'Beard Trim & Shape',
    description: 'Beard trim, line-up and hot towel finish.',
    prefix: 'B',
    avgDurationMinutes: 15,
    publicId: 'stylestudio-panipat-beard',
    color: '#F59E0B',
  });
  const salonCounter = await prisma.counter.create({
    data: { organizationId: salon.id, branchId: salonBranch.id, name: 'Chair 01', description: 'Master stylist chair' },
  });
  await prisma.counterService.createMany({
    data: [
      { organizationId: salon.id, counterId: salonCounter.id, serviceId: haircut.service.id },
      { organizationId: salon.id, counterId: salonCounter.id, serviceId: beard.service.id },
    ],
  });
  const salonReception = await createUser('Riya Kapoor', 'reception@stylestudio.dev', DEMO_PASSWORD, '9820020002');
  const stylist = await createUser('Arjun Rawat', 'stylist@stylestudio.dev', DEMO_PASSWORD, '9820020003');
  await createMembership(salon.id, owner2.id, OrgRole.OWNER, 'Owner', [salonBranch.id]);
  await createMembership(salon.id, salonReception.id, OrgRole.RECEPTIONIST, 'Front Desk', [salonBranch.id]);
  await createMembership(salon.id, stylist.id, OrgRole.SERVICE_STAFF, 'Master Stylist', [salonBranch.id], [salonCounter.id]);

  let salonHistory = 0;
  salonHistory += await seedHistory({
    orgId: salon.id, branchId: salonBranch.id, queueId: haircut.queue.id, serviceId: haircut.service.id,
    prefix: 'H', avgDuration: 25, counterIds: [salonCounter.id], days: 14, dailyMin: 6, dailyMax: 10, isDemo: true,
  });
  salonHistory += await seedHistory({
    orgId: salon.id, branchId: salonBranch.id, queueId: beard.queue.id, serviceId: beard.service.id,
    prefix: 'B', avgDuration: 15, counterIds: [salonCounter.id], days: 14, dailyMin: 4, dailyMax: 8, isDemo: true,
  });
  const salonToday = [
    buildToken({ orgId: salon.id, branchId: salonBranch.id, queueId: haircut.queue.id, serviceId: haircut.service.id, prefix: 'H', date: today, sequence: 1, status: TokenStatus.SERVING, joinedAt: new Date(now.getTime() - 32 * 60_000), calledAt: new Date(now.getTime() - 8 * 60_000), servingStartedAt: new Date(now.getTime() - 6 * 60_000), counterId: salonCounter.id, customerName: 'Dev Malhotra', customerPhone: '9820021111', isDemo: true }),
    buildToken({ orgId: salon.id, branchId: salonBranch.id, queueId: haircut.queue.id, serviceId: haircut.service.id, prefix: 'H', date: today, sequence: 2, status: TokenStatus.WAITING, joinedAt: new Date(now.getTime() - 18 * 60_000), customerName: 'Ishita Sethi', customerPhone: '9820022222', isDemo: true }),
    buildToken({ orgId: salon.id, branchId: salonBranch.id, queueId: haircut.queue.id, serviceId: haircut.service.id, prefix: 'H', date: today, sequence: 3, status: TokenStatus.WAITING, joinedAt: new Date(now.getTime() - 9 * 60_000), customerName: 'Raghav Batra', customerPhone: '9820023333', isDemo: true }),
    buildToken({ orgId: salon.id, branchId: salonBranch.id, queueId: beard.queue.id, serviceId: beard.service.id, prefix: 'B', date: today, sequence: 1, status: TokenStatus.WAITING, joinedAt: new Date(now.getTime() - 14 * 60_000), customerName: 'Sameer Khanna', customerPhone: '9820024444', isDemo: true }),
    buildToken({ orgId: salon.id, branchId: salonBranch.id, queueId: beard.queue.id, serviceId: beard.service.id, prefix: 'B', date: today, sequence: 2, status: TokenStatus.WAITING, joinedAt: new Date(now.getTime() - 5 * 60_000), customerName: 'Yash Tandon', customerPhone: '9820025555', isDemo: true }),
  ];
  await prisma.queueToken.createMany({ data: salonToday });
  await prisma.dailyTokenCounter.createMany({
    data: [
      { organizationId: salon.id, branchId: salonBranch.id, queueId: haircut.queue.id, serviceDate: today, lastSequence: 3 },
      { organizationId: salon.id, branchId: salonBranch.id, queueId: beard.queue.id, serviceDate: today, lastSequence: 2 },
    ],
  });

  // =========================================================================
  // Organization 3: Advanced Diagnostics (fresh workspace, empty states)
  // =========================================================================
  const owner3 = await createUser('Dr. Priya Nair', 'owner@advanceddiagnostics.dev', DEMO_PASSWORD, '9830030001');
  const diagnostics = await createOrganization(
    {
      name: 'Advanced Diagnostics',
      slug: 'advanced-diagnostics',
      category: 'Diagnostic Laboratory',
      description: 'NABL-accredited pathology and imaging centre.',
      brandColor: '#2563EB',
      tagline: 'Accurate reports, sooner.',
      city: 'New Delhi',
      state: 'Delhi',
      phone: '+91 11 4100 3000',
      email: 'hello@advanceddiagnostics.dev',
      addressLine: 'B-14, Ring Road Market',
      postalCode: '110024',
    },
    owner3.id,
  );
  // New workspace: has plan + owner only, no branches yet â€” shows onboarding/empty states
  await createMembership(diagnostics.id, owner3.id, OrgRole.OWNER, 'Owner', []);
  await prisma.organization.update({
    where: { id: diagnostics.id },
    data: { demoMode: false, onboardingStep: 1, onboardingCompletedAt: null },
  });

  console.log('âœ“ Organizations: City Care Clinic, Style Studio Salon, Advanced Diagnostics');
  console.log('');
  console.log('Demo credentials (development only):');
  console.log(`  Super admin     ${SUPER_ADMIN_EMAIL} / ${SUPER_ADMIN_PASSWORD}`);
  console.log(`  Clinic owner    owner@citycare.dev / ${DEMO_PASSWORD}`);
  console.log(`  Branch manager  manager@citycare.dev / ${DEMO_PASSWORD}`);
  console.log(`  Receptionist    reception@citycare.dev / ${DEMO_PASSWORD}`);
  console.log(`  Doctor          doctor@citycare.dev / ${DEMO_PASSWORD}`);
  console.log(`  Salon owner     owner@stylestudio.dev / ${DEMO_PASSWORD}`);
  console.log(`  Salon reception reception@stylestudio.dev / ${DEMO_PASSWORD}`);
  console.log(`  New workspace   owner@advanceddiagnostics.dev / ${DEMO_PASSWORD}`);
  console.log(`  Public QR demo  ${process.env.WEB_APP_URL || 'http://localhost:3000'}/join/citycare-sonipat`);
  console.log(`  Display demo    ${process.env.WEB_APP_URL || 'http://localhost:3000'}/display/citycare-sonipat-display`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

