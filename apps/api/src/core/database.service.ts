import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, PrismaClient, Tx } from '@queueless/database';
import { AppConfigService } from './config.service';

const TX_OPTIONS = { timeout: 25_000, maxWait: 15_000 };

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(config: AppConfigService) {
    this.client = createPrismaClient({ datasourceUrl: config.databaseUrl });
  }

  /**
   * Run a unit of work inside a transaction scoped to a single organization.
   * Row-Level Security (RLS) ensures only rows of that organization are visible/writable.
   */
  async withTenant<T>(organizationId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org_id', ${organizationId}, true)`;
      return fn(tx);
    }, TX_OPTIONS);
  }

  /**
   * Run a unit of work with RLS bypassed. Reserved for cross-tenant platform operations
   * (auth context lookups, public-id resolution, platform administration, background jobs).
   */
  async withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    }, TX_OPTIONS);
  }

  async ping(): Promise<boolean> {
    try {
      await this.client.$queryRaw`SELECT 1`;
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
