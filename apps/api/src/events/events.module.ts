import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { QueueModule } from '../queue/queue.module';
import { OutboxProcessor } from './outbox.processor';

@Module({
  imports: [QueueModule, NotificationsModule],
  providers: [OutboxProcessor],
  exports: [OutboxProcessor],
})
export class EventsModule {}
