import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@queueless/shared';
import {
  appointmentListQuerySchema,
  checkInAppointmentSchema,
  createAppointmentSchema,
  customerListQuerySchema,
  updateAppointmentSchema,
  type CreateAppointmentInput,
} from '@queueless/validation';
import { z } from 'zod';
import { ClientMetaParam, CurrentAuth, CurrentOrg, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody, ZParam, ZQuery } from '../common/zod.pipe';
import { AppointmentsService } from './appointments.service';
import { CustomersService } from './customers.service';

const uuidParam = z.string().uuid();

@ApiTags('Customers')
@ApiBearerAuth()
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  list(@CurrentOrg() org: RequestOrg, @Query(ZQuery(customerListQuerySchema)) query: z.infer<typeof customerListQuerySchema>) {
    return this.customers.listCustomers(org, query);
  }
}

@ApiTags('Appointments')
@ApiBearerAuth()
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.CUSTOMER_READ)
  list(
    @CurrentOrg() org: RequestOrg,
    @Query(ZQuery(appointmentListQuerySchema)) query: z.infer<typeof appointmentListQuerySchema>,
  ) {
    return this.appointments.listAppointments(org, query);
  }

  @Post()
  @RequirePermissions(PERMISSIONS.CUSTOMER_MANAGE)
  create(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(createAppointmentSchema)) body: CreateAppointmentInput,
  ) {
    return this.appointments.createAppointment(org, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.CUSTOMER_MANAGE)
  update(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(updateAppointmentSchema)) body: z.infer<typeof updateAppointmentSchema>,
  ) {
    return this.appointments.updateAppointment(org, id, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }

  @Post(':id/check-in')
  @RequirePermissions(PERMISSIONS.CUSTOMER_MANAGE, PERMISSIONS.TOKEN_CREATE)
  checkIn(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Param('id', ZParam(uuidParam)) id: string,
    @Body(ZBody(checkInAppointmentSchema.default({}))) body: { priority?: boolean },
  ) {
    return this.appointments.checkInAppointment(org, id, body, {
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });
  }
}
