import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import { analyticsExportQuerySchema, analyticsQuerySchema, type AnalyticsQueryInput } from '@queueless/validation';
import type { z } from 'zod';
import { CurrentOrg, RequirePermissions } from '../common/decorators';
import type { RequestOrg } from '../common/request.types';
import { ZQuery } from '../common/zod.pipe';
import { AnalyticsService } from './analytics.service';

@ApiTags('Analytics')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.ANALYTICS_READ)
  overview(@CurrentOrg() org: RequestOrg, @Query(ZQuery(analyticsQuerySchema)) query: AnalyticsQueryInput) {
    return this.analytics.getOverview(org, query);
  }

  @Get('export')
  @RequirePermissions(PERMISSIONS.ANALYTICS_READ)
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="queueless-analytics.csv"')
  export(
    @CurrentOrg() org: RequestOrg,
    @Query(ZQuery(analyticsExportQuerySchema)) query: z.infer<typeof analyticsExportQuerySchema>,
  ) {
    return this.analytics.exportCsv(org, query);
  }
}
