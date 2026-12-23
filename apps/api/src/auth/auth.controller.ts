import { Body, Controller, Get, HttpCode, Param, Patch, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  acceptInviteSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  inviteInfoSchema,
  loginSchema,
  registerSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  updateProfileSchema,
  verifyEmailSchema,
  type AcceptInviteInput,
  type ChangePasswordInput,
  type LoginInput,
  type RegisterInput,
  type UpdateProfileInput,
} from '@queueless/validation';
import { AppConfigService } from '../core/config.service';
import { ClientMetaParam, CurrentAuth, CurrentUser, Public } from '../common/decorators';
import type { ClientMeta } from '../common/request.types';
import { ZBody, ZParam } from '../common/zod.pipe';
import { AuthService, type IssuedSession } from './auth.service';
import { clearAuthCookies, readRefreshCookie, setAuthCookies } from './cookies';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: AppConfigService,
  ) {}

  private withCookies(res: Response, issued: IssuedSession) {
    setAuthCookies(res, this.config, {
      accessToken: issued.response.accessToken,
      refreshToken: issued.refreshToken,
    });
    return issued.response;
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('register')
  async register(
    @Body(ZBody(registerSchema)) body: RegisterInput,
    @ClientMetaParam() meta: ClientMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withCookies(res, await this.auth.register(body, meta));
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(ZBody(loginSchema)) body: LoginInput,
    @ClientMetaParam() meta: ClientMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.withCookies(res, await this.auth.login(body, meta));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @ClientMetaParam() meta: ClientMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = await this.auth.refresh(readRefreshCookie(req), meta);
    return this.withCookies(res, issued);
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readRefreshCookie(req));
    clearAuthCookies(res, this.config);
    return { ok: true };
  }

  @Get('me')
  async me(@CurrentUser() user: { id: string }) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  async updateProfile(@CurrentUser() user: { id: string }, @Body(ZBody(updateProfileSchema)) body: UpdateProfileInput) {
    return this.auth.updateProfile(user.id, body);
  }

  @Post('change-password')
  @HttpCode(200)
  async changePassword(
    @CurrentUser() user: { id: string },
    @CurrentAuth() auth: { sessionId: string },
    @Body(ZBody(changePasswordSchema)) body: ChangePasswordInput,
  ) {
    return this.auth.changePassword(user.id, auth.sessionId, body);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(200)
  async forgotPassword(@Body(ZBody(forgotPasswordSchema)) body: { email: string }, @ClientMetaParam() meta: ClientMeta) {
    return this.auth.forgotPassword(body.email, meta);
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(@Body(ZBody(resetPasswordSchema)) body: { token: string; password: string }, @ClientMetaParam() meta: ClientMeta) {
    return this.auth.resetPassword(body.token, body.password, meta);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body(ZBody(verifyEmailSchema)) body: { token: string }) {
    return this.auth.verifyEmail(body.token);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(200)
  async resendVerification(@Body(ZBody(resendVerificationSchema)) body: { email: string }) {
    return this.auth.resendVerification(body.email);
  }

  @Public()
  @Get('invite/:token')
  async inviteInfo(@Param(ZParam(inviteInfoSchema)) params: { token: string }) {
    return this.auth.inviteInfo(params.token);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('accept-invite')
  async acceptInvite(
    @Body(ZBody(acceptInviteSchema)) body: AcceptInviteInput,
    @CurrentAuth() auth: { user: { id: string } } | undefined,
    @ClientMetaParam() meta: ClientMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = await this.auth.acceptInvite(body.token, body, auth?.user.id ?? null, meta);
    return this.withCookies(res, issued);
  }
}
