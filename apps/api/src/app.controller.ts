import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from './common/decorators';
import { AppConfigService } from './core/config.service';
import { DatabaseService } from './core/database.service';

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
  ) {}

  @Public()
  @Get('health')
  async health() {
    const dbOk = await this.db.ping();
    return {
      status: dbOk ? 'ok' : 'degraded',
      service: 'queueless-api',
      version: '1.0.0',
      environment: this.config.nodeEnv,
      database: dbOk ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }
}
