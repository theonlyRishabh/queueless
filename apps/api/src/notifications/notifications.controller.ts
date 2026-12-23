import { Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { NotificationDto, Paginated } from '@queueless/shared';
import { idParamSchema } from '@queueless/validation';
import { CurrentUser } from '../common/decorators';
import { ZParam } from '../common/zod.pipe';
import { NotificationsService } from './notifications.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function headerOrgId(req: Request): string | null {
  const raw = req.headers['x-organization-id'] ?? req.headers['x-org-id'];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value && UUID_RE.test(value) ? value : null;
}

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  async list(
    @CurrentUser() user: { id: string },
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>,
  ): Promise<Paginated<NotificationDto> & { unreadCount: number }> {
    const orgId = headerOrgId(req);
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
    const unreadOnly = query.unread === 'true';
    const [result, unreadCount] = await Promise.all([
      this.notifications.listForUser(user.id, orgId, { page, pageSize, unreadOnly }),
      this.notifications.unreadCount(user.id, orgId),
    ]);
    return { ...result, unreadCount };
  }

  @Post('read-all')
  @HttpCode(200)
  async markAllRead(@CurrentUser() user: { id: string }, @Req() req: Request): Promise<{ ok: true; updated: number }> {
    return this.notifications.markAllRead(user.id, headerOrgId(req));
  }

  @Post(':id/read')
  @HttpCode(200)
  async markRead(
    @CurrentUser() user: { id: string },
    @Param(ZParam(idParamSchema)) params: { id: string },
  ): Promise<{ ok: true }> {
    return this.notifications.markRead(user.id, params.id);
  }
}
