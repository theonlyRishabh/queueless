import { Module } from '@nestjs/common';
import { BranchesController } from '../branches/branches.controller';
import { BranchesService } from '../branches/branches.service';
import { CountersController } from '../counters/counters.controller';
import { CountersService } from '../counters/counters.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { ServicesController } from '../services/services.controller';
import { ServicesService } from '../services/services.service';
import { StaffController } from '../staff/staff.controller';
import { StaffService } from '../staff/staff.service';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { PlanLimitsService } from './plan-limits.service';

@Module({
  imports: [NotificationsModule],
  controllers: [
    OrganizationsController,
    BranchesController,
    ServicesController,
    CountersController,
    StaffController,
  ],
  providers: [
    PlanLimitsService,
    OrganizationsService,
    BranchesService,
    ServicesService,
    CountersService,
    StaffService,
  ],
  exports: [PlanLimitsService, OrganizationsService],
})
export class OrganizationsModule {}
