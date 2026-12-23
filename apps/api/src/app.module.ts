import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AnalyticsModule } from './analytics/analytics.module';
import { AppController } from './app.controller';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { AccessGuard } from './common/guards/access.guard';
import { AuthGuard } from './common/guards/auth.guard';
import { AllExceptionsFilter } from './common/exception.filter';
import { CoreModule } from './core/core.module';
import { CustomersModule } from './customers/customers.module';
import { DisplaysModule } from './displays/displays.module';
import { EventsModule } from './events/events.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PlatformModule } from './platform/platform.module';
import { PublicModule } from './public/public.module';
import { QueueModule } from './queue/queue.module';
import { RealtimeModule } from './realtime/realtime.module';
import { SupportModule } from './support/support.module';

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 600 }],
      skipIf: () => process.env.NODE_ENV === 'test' || process.env.DISABLE_THROTTLE === 'true',
    }),
    CoreModule,
    AuthModule,
    NotificationsModule,
    RealtimeModule,
    OrganizationsModule,
    QueueModule,
    EventsModule,
    CustomersModule,
    DisplaysModule,
    PublicModule,
    AnalyticsModule,
    BillingModule,
    SupportModule,
    PlatformModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
