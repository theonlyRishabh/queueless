import { Body, Controller, Get, Headers, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { PERMISSIONS } from '@queueless/shared';
import { checkoutSchema, devActivateSchema, verifyPaymentSchema } from '@queueless/validation';
import { z } from 'zod';
import { AllowSuspended, ClientMetaParam, CurrentAuth, CurrentOrg, Public, RequirePermissions } from '../common/decorators';
import type { ClientMeta, RequestAuth, RequestOrg } from '../common/request.types';
import { ZBody } from '../common/zod.pipe';
import { BillingService } from './billing.service';

@ApiTags('Billing')
@Controller('billing')
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @Get('plans')
  listPlans() {
    return this.billing.listPublicPlans();
  }

  @ApiBearerAuth()
  @Get('subscription')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  getSubscription(@CurrentOrg() org: RequestOrg) {
    return this.billing.getSubscription(org);
  }

  @ApiBearerAuth()
  @Get('payments')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  listPayments(@CurrentOrg() org: RequestOrg) {
    return this.billing.listPayments(org);
  }

  @ApiBearerAuth()
  @Post('checkout')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  checkout(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(checkoutSchema)) body: z.infer<typeof checkoutSchema>,
  ) {
    return this.billing.createCheckout(org, { userId: auth.user.id, name: auth.user.name, email: auth.user.email, ip: meta.ip, userAgent: meta.userAgent }, body);
  }

  @ApiBearerAuth()
  @Post('verify')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  verify(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(verifyPaymentSchema)) body: z.infer<typeof verifyPaymentSchema>,
  ) {
    return this.billing.verifyPayment(org, { userId: auth.user.id, name: auth.user.name, email: auth.user.email, ip: meta.ip, userAgent: meta.userAgent }, body);
  }

  @ApiBearerAuth()
  @Post('dev-activate')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  devActivate(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
    @Body(ZBody(devActivateSchema)) body: z.infer<typeof devActivateSchema>,
  ) {
    return this.billing.devActivate(org, { userId: auth.user.id, name: auth.user.name, email: auth.user.email, ip: meta.ip, userAgent: meta.userAgent }, body);
  }

  @ApiBearerAuth()
  @Post('cancel')
  @AllowSuspended()
  @RequirePermissions(PERMISSIONS.ORG_BILLING)
  cancel(
    @CurrentOrg() org: RequestOrg,
    @CurrentAuth() auth: RequestAuth,
    @ClientMetaParam() meta: ClientMeta,
  ) {
    return this.billing.cancelSubscription(org, { userId: auth.user.id, name: auth.user.name, email: auth.user.email, ip: meta.ip, userAgent: meta.userAgent });
  }

  @Public()
  @Post('webhook/razorpay')
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Body() body: unknown,
  ) {
    return this.billing.handleRazorpayWebhook(req.rawBody, signature, body);
  }
}
