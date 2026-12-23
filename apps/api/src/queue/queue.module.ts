import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module';
import { QueueEngineService } from './queue-engine.service';
import { QueueController } from './queue.controller';
import { QueueService } from './queue.service';
import { QueueViewService } from './queue-view.service';
import { TokenController } from './token.controller';
import { TokenService } from './token.service';
import { WaitTimeService } from './wait-time.service';

@Module({
  imports: [OrganizationsModule],
  controllers: [QueueController, TokenController],
  providers: [WaitTimeService, QueueViewService, TokenService, QueueEngineService, QueueService],
  exports: [WaitTimeService, QueueViewService, TokenService, QueueEngineService, QueueService],
})
export class QueueModule {}
