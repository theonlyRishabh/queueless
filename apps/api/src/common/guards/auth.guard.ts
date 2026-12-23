import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CanActivate, ExecutionContext } from '@nestjs/common';
import { AppException } from '../app-exception';
import { IS_PUBLIC_KEY } from '../decorators';
import type { AuthenticatedRequest } from '../request.types';
import { extractAccessToken } from '../../auth/cookies';
import { AuthService } from '../../auth/auth.service';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractAccessToken(req);
    if (!token) {
      if (isPublic) return true;
      throw new AppException('UNAUTHENTICATED', 'Please sign in to continue.', 401);
    }
    const auth = await this.auth.authenticate(token);
    if (!auth) {
      if (isPublic) return true;
      throw new AppException('UNAUTHENTICATED', 'Your session has expired. Please sign in again.', 401);
    }
    req.auth = auth;
    return true;
  }
}
