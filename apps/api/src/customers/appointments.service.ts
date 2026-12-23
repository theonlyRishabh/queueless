import { Injectable } from '@nestjs/common';
import { Prisma, type AppointmentStatus } from '@queueless/database';
import type { PublicTicketView, StaffQueueSnapshot, StaffQueueToken } from '@queueless/shared';
import type { CreateAppointmentInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import { allowedBranchIds, assertBranchInScope, type RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { DatabaseService } from '../core/database.service';
import { TokenService } from '../queue/token.service';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;
type UpdateAppointmentBody = {
  status?: 'BOOKED' | 'CANCELLED' | 'NO_SHOW' | 'COMPLETED';
  scheduledAt?: string;
  notes?: string;
};

export interface AppointmentDto {
  id: string;
  branchId: string;
  branchName: string;
  serviceId: string;
  serviceName: string;
  customerName: string;
  customerPhone: string;
  scheduledAt: string;
  status: AppointmentStatus;
  notes: string | null;
  token: { id: string; publicId: string; tokenNumber: string; status: string } | null;
  createdAt: string;
}

export interface CheckInResult {
  appointment: AppointmentDto;
  token: StaffQueueToken;
  snapshot: StaffQueueSnapshot;
  ticket?: PublicTicketView;
}

const appointmentInclude = {
  branch: { select: { name: true } },
  service: { select: { name: true } },
  token: { select: { id: true, publicId: true, tokenNumber: true, status: true } },
} satisfies Prisma.AppointmentInclude;

type AppointmentRow = Prisma.AppointmentGetPayload<{ include: typeof appointmentInclude }>;

function toDto(row: AppointmentRow): AppointmentDto {
  return {
    id: row.id,
    branchId: row.branchId,
    branchName: row.branch.name,
    serviceId: row.serviceId,
    serviceName: row.service.name,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    scheduledAt: row.scheduledAt.toISOString(),
    status: row.status,
    notes: row.notes,
    token: row.token
      ? { id: row.token.id, publicId: row.token.publicId, tokenNumber: row.token.tokenNumber, status: row.token.status }
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function tzOffsetMinutes(date: Date, timeZone: string): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
    const asUtc = Date.UTC(
      Number(map.year),
      Number(map.month) - 1,
      Number(map.day),
      Number(map.hour) === 24 ? 0 : Number(map.hour),
      Number(map.minute),
      Number(map.second),
    );
    return Math.round((asUtc - date.getTime()) / 60000);
  } catch {
    return 0;
  }
}

function zonedDayBounds(dateStr: string, timeZone: string): { start: Date; end: Date } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const midnightUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  const offsetAt = (utcMs: number) => tzOffsetMinutes(new Date(utcMs), timeZone);
  const startMs = midnightUtc - offsetAt(midnightUtc + 12 * 3600 * 1000) * 60000;
  const nextMidnightUtc = midnightUtc + 24 * 3600 * 1000;
  const endMs = nextMidnightUtc - offsetAt(nextMidnightUtc + 12 * 3600 * 1000) * 60000;
  return { start: new Date(startMs), end: new Date(endMs) };
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
  ) {}

  async listAppointments(
    org: RequestOrg,
    query: { date?: string; branchId?: string; status?: string; page: number; pageSize: number },
  ): Promise<{ items: AppointmentDto[]; total: number; page: number; pageSize: number; totalPages: number }> {
    const scope = allowedBranchIds(org);
    if (query.branchId) assertBranchInScope(scope, query.branchId);
    const branchId = query.branchId ?? (scope !== null && scope.length === 1 ? scope[0] : undefined);
    return this.db.withTenant(org.organizationId, async (tx) => {
      const organization = await tx.organization.findFirst({ where: { id: org.organizationId }, select: { timezone: true } });
      const timezone = organization?.timezone ?? 'Asia/Kolkata';
      let scheduledFilter: Prisma.DateTimeFilter | undefined;
      if (query.date) {
        const { start, end } = zonedDayBounds(query.date, timezone);
        scheduledFilter = { gte: start, lt: end };
      }
      const where: Prisma.AppointmentWhereInput = {
        organizationId: org.organizationId,
        ...(branchId ? { branchId } : scope !== null ? { branchId: { in: scope } } : {}),
        ...(query.status ? { status: query.status as AppointmentStatus } : {}),
        ...(scheduledFilter ? { scheduledAt: scheduledFilter } : {}),
      };
      const [total, rows] = await Promise.all([
        tx.appointment.count({ where }),
        tx.appointment.findMany({
          where,
          include: appointmentInclude,
          orderBy: { scheduledAt: 'asc' },
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
        }),
      ]);
      return {
        items: rows.map(toDto),
        total,
        page: query.page,
        pageSize: query.pageSize,
        totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      };
    });
  }

  async createAppointment(org: RequestOrg, input: CreateAppointmentInput, meta: AuditMeta): Promise<AppointmentDto> {
    const scope = allowedBranchIds(org);
    assertBranchInScope(scope, input.branchId);
    const row = await this.db.withTenant(org.organizationId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: input.branchId, organizationId: org.organizationId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) throw new AppException('BRANCH_NOT_FOUND', 'Branch not found.', 404);
      const service = await tx.service.findFirst({
        where: { id: input.serviceId, organizationId: org.organizationId, branchId: input.branchId, deletedAt: null, isActive: true },
        select: { id: true },
      });
      if (!service) throw new AppException('SERVICE_NOT_FOUND', 'Service not found in this branch.', 404);

      const created = await tx.appointment.create({
        data: {
          organizationId: org.organizationId,
          branchId: input.branchId,
          serviceId: input.serviceId,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          scheduledAt: new Date(input.scheduledAt),
          notes: input.notes?.trim() || null,
          status: 'BOOKED',
        },
        include: appointmentInclude,
      });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'appointment.created',
        entityType: 'appointment',
        entityId: created.id,
        metadata: { customerName: created.customerName, scheduledAt: created.scheduledAt.toISOString() },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return created;
    });
    return toDto(row);
  }

  async updateAppointment(
    org: RequestOrg,
    appointmentId: string,
    input: UpdateAppointmentBody,
    meta: AuditMeta,
  ): Promise<AppointmentDto> {
    const scope = allowedBranchIds(org);
    const row = await this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.appointment.findFirst({
        where: { id: appointmentId, organizationId: org.organizationId },
        include: { token: { select: { id: true, status: true } } },
      });
      if (!existing) throw new AppException('APPOINTMENT_NOT_FOUND', 'Appointment not found.', 404);
      assertBranchInScope(scope, existing.branchId);

      const data: Prisma.AppointmentUpdateInput = {};
      if (input.notes !== undefined) data.notes = input.notes.trim() || null;
      if (input.scheduledAt !== undefined) {
        if (existing.status !== 'BOOKED') {
          throw new AppException('APPOINTMENT_STATE_INVALID', 'Only booked appointments can be rescheduled.', 409);
        }
        data.scheduledAt = new Date(input.scheduledAt);
      }
      if (input.status !== undefined && input.status !== existing.status) {
        if (existing.status !== 'BOOKED') {
          throw new AppException('APPOINTMENT_STATE_INVALID', 'This appointment can no longer be changed.', 409);
        }
        data.status = input.status;
      }
      if (Object.keys(data).length === 0) {
        const current = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, include: appointmentInclude });
        return current;
      }
      const updated = await tx.appointment.update({ where: { id: appointmentId }, data, include: appointmentInclude });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'appointment.updated',
        entityType: 'appointment',
        entityId: appointmentId,
        metadata: { fields: Object.keys(input), status: input.status },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return updated;
    });
    return toDto(row);
  }

  async checkInAppointment(org: RequestOrg, appointmentId: string, input: { priority?: boolean }, meta: AuditMeta): Promise<CheckInResult> {
    const scope = allowedBranchIds(org);

    const appointment = await this.db.withTenant(org.organizationId, async (tx) => {
      const existing = await tx.appointment.findFirst({
        where: { id: appointmentId, organizationId: org.organizationId },
        include: { service: { select: { name: true } }, branch: { select: { name: true } } },
      });
      if (!existing) throw new AppException('APPOINTMENT_NOT_FOUND', 'Appointment not found.', 404);
      assertBranchInScope(scope, existing.branchId);
      if (existing.status !== 'BOOKED') {
        throw new AppException(
          'APPOINTMENT_NOT_BOOKED',
          existing.status === 'CHECKED_IN' ? 'This appointment has already been checked in.' : 'This appointment is no longer active.',
          409,
        );
      }
      const queue = await tx.queue.findUnique({ where: { serviceId: existing.serviceId }, select: { id: true } });
      if (!queue) throw new AppException('QUEUE_NOT_FOUND', 'The queue for this service could not be found.', 409);
      const claimed = await tx.appointment.updateMany({
        where: { id: appointmentId, organizationId: org.organizationId, status: 'BOOKED' },
        data: { status: 'CHECKED_IN' },
      });
      if (claimed.count === 0) {
        throw new AppException('APPOINTMENT_NOT_BOOKED', 'This appointment has already been checked in.', 409);
      }
      return { ...existing, queueId: queue.id };
    });

    try {
      const created = await this.tokens.createToken({
        organizationId: org.organizationId,
        queueId: appointment.queueId,
        branchScope: scope,
        actor: { type: 'USER', id: meta.actorUserId, name: meta.actorName, membershipId: org.membership.id },
        input: {
          customerName: appointment.customerName,
          customerPhone: appointment.customerPhone,
          notes: appointment.notes,
          priority: input.priority ?? false,
          priorityReason: input.priority ? 'Appointment priority' : null,
          source: 'APPOINTMENT',
          appointmentId: appointment.id,
          requirePhone: false,
          sendNotification: true,
          idempotencyKey: `appointment:${appointment.id}`,
        },
      });

      await this.db.withTenant(org.organizationId, async (tx) => {
        await this.audit.log({
          tx,
          organizationId: org.organizationId,
          actorUserId: meta.actorUserId,
          actorName: meta.actorName,
          action: 'appointment.checked_in',
          entityType: 'appointment',
          entityId: appointment.id,
          metadata: { tokenId: created.tokenId, tokenNumber: created.tokenNumber },
          ip: meta.ip,
          userAgent: meta.userAgent,
        });
      });

      const row = await this.db.withTenant(org.organizationId, (tx) =>
        tx.appointment.findUniqueOrThrow({ where: { id: appointment.id }, include: appointmentInclude }),
      );

      return {
        appointment: toDto(row),
        token: created.token,
        snapshot: created.snapshot,
        ...(created.ticket ? { ticket: created.ticket } : {}),
      };
    } catch (err) {
      await this.db
        .withTenant(org.organizationId, (tx) =>
          tx.appointment.updateMany({
            where: { id: appointment.id, organizationId: org.organizationId, status: 'CHECKED_IN' },
            data: { status: 'BOOKED' },
          }),
        )
        .catch(() => undefined);
      throw err;
    }
  }
}
