import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module';
import { AppointmentsService } from './appointments.service';
import { AppointmentsController, CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  imports: [QueueModule],
  controllers: [CustomersController, AppointmentsController],
  providers: [CustomersService, AppointmentsService],
  exports: [CustomersService, AppointmentsService],
})
export class CustomersModule {}
