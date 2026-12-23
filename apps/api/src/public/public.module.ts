import { Module } from '@nestjs/common';
import { DisplaysModule } from '../displays/displays.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { QueueModule } from '../queue/queue.module';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [QueueModule, DisplaysModule, NotificationsModule],
  controllers: [PublicController],
  providers: [PublicService],
  exports: [PublicService],
})
export class PublicModule {}
