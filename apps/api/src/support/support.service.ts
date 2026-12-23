import { Injectable } from '@nestjs/common';
import type { Prisma, SupportMessage, SupportTicket } from '@queueless/database';
import type { SupportMessageDto, SupportTicketDto } from '@queueless/shared';
import type { CreateSupportTicketInput } from '@queueless/validation';
import { AppException } from '../common/app-exception';
import type { RequestOrg } from '../common/request.types';
import { AuditService, type AuditLogInput } from '../core/audit.service';
import { CryptoService } from '../core/crypto.service';
import { DatabaseService } from '../core/database.service';

type AuditMeta = Pick<AuditLogInput, 'actorUserId' | 'actorName' | 'ip' | 'userAgent'>;

function toMessageDto(m: SupportMessage): SupportMessageDto {
  return {
    id: m.id,
    authorName: m.authorName,
    authorId: m.authorId,
    isStaff: m.isStaff,
    body: m.body,
    createdAt: m.createdAt.toISOString(),
  };
}

function toTicketDto(t: SupportTicket, messages?: SupportMessage[]): SupportTicketDto {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    organizationId: t.organizationId,
    subject: t.subject,
    description: t.description,
    priority: t.priority as SupportTicketDto['priority'],
    status: t.status as SupportTicketDto['status'],
    assignedToId: t.assignedToId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(messages ? { messages: messages.map(toMessageDto) } : {}),
  };
}

@Injectable()
export class SupportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async listTickets(org: RequestOrg): Promise<SupportTicketDto[]> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const rows = await tx.supportTicket.findMany({
        where: { organizationId: org.organizationId },
        orderBy: { updatedAt: 'desc' },
        take: 100,
      });
      return rows.map((t) => toTicketDto(t));
    });
  }

  async getTicket(org: RequestOrg, ticketId: string): Promise<SupportTicketDto> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const ticket = await tx.supportTicket.findFirst({
        where: { id: ticketId, organizationId: org.organizationId },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
      if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
      return toTicketDto(ticket, ticket.messages);
    });
  }

  async createTicket(org: RequestOrg, input: CreateSupportTicketInput, meta: AuditMeta): Promise<SupportTicketDto> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const ticketNumber = `SUP-${this.crypto.randomId(8).toUpperCase()}`;
      const ticket = await tx.supportTicket.create({
        data: {
          organizationId: org.organizationId,
          ticketNumber,
          createdById: meta.actorUserId!,
          subject: input.subject,
          description: input.description,
          priority: input.priority,
          status: 'OPEN',
          messages: {
            create: {
              organizationId: org.organizationId,
              authorId: meta.actorUserId ?? null,
              authorName: meta.actorName ?? 'Customer',
              isStaff: false,
              body: input.description,
            },
          },
        },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'support.ticket_created',
        entityType: 'support_ticket',
        entityId: ticket.id,
        metadata: { ticketNumber: ticket.ticketNumber, subject: ticket.subject, priority: ticket.priority },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return toTicketDto(ticket, ticket.messages);
    });
  }

  async replyToTicket(org: RequestOrg, ticketId: string, body: string, meta: AuditMeta): Promise<SupportTicketDto> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const ticket = await tx.supportTicket.findFirst({ where: { id: ticketId, organizationId: org.organizationId } });
      if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
      if (ticket.status === 'CLOSED') {
        throw new AppException('TICKET_CLOSED', 'This ticket is closed. Please create a new ticket for further help.', 409);
      }
      await tx.supportMessage.create({
        data: {
          organizationId: org.organizationId,
          ticketId: ticket.id,
          authorId: meta.actorUserId ?? null,
          authorName: meta.actorName ?? 'Customer',
          isStaff: false,
          body,
        },
      });
      const nextStatus = ticket.status === 'RESOLVED' || ticket.status === 'WAITING' ? 'OPEN' : ticket.status;
      await tx.supportTicket.update({
        where: { id: ticket.id },
        data: { status: nextStatus, updatedAt: new Date() },
      });
      const updated = await tx.supportTicket.findUniqueOrThrow({
        where: { id: ticket.id },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
      await this.audit.log({
        tx,
        organizationId: org.organizationId,
        actorUserId: meta.actorUserId,
        actorName: meta.actorName,
        action: 'support.ticket_replied',
        entityType: 'support_ticket',
        entityId: ticket.id,
        metadata: { ticketNumber: ticket.ticketNumber },
        ip: meta.ip,
        userAgent: meta.userAgent,
      });
      return toTicketDto(updated, updated.messages);
    });
  }

  async closeTicket(org: RequestOrg, ticketId: string, meta: AuditMeta): Promise<SupportTicketDto> {
    return this.db.withTenant(org.organizationId, async (tx) => {
      const ticket = await tx.supportTicket.findFirst({ where: { id: ticketId, organizationId: org.organizationId } });
      if (!ticket) throw new AppException('TICKET_NOT_FOUND', 'Support ticket not found.', 404);
      const updated = await tx.supportTicket.update({
        where: { id: ticket.id },
        data: { status: 'CLOSED', updatedAt: new Date() },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      });
      return toTicketDto(updated, updated.messages);
    });
  }
}

export type { Prisma };
