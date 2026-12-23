import type { Response } from 'express';
import type { Request } from 'express';
import type { AppConfigService } from '../core/config.service';

export const ACCESS_COOKIE = 'ql_access';
export const REFRESH_COOKIE = 'ql_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

function cookieBase(config: AppConfigService) {
  return {
    httpOnly: true as const,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
    domain: config.cookieDomain,
  };
}

export function setAuthCookies(res: Response, config: AppConfigService, tokens: IssuedTokens): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, {
    ...cookieBase(config),
    path: '/',
    maxAge: config.accessTokenTtlSeconds * 1000,
  });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...cookieBase(config),
    path: REFRESH_COOKIE_PATH,
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response, config: AppConfigService): void {
  res.clearCookie(ACCESS_COOKIE, { ...cookieBase(config), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase(config), path: REFRESH_COOKIE_PATH });
}

export function extractAccessToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const cookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[ACCESS_COOKIE];
  return cookie || null;
}

export function readRefreshCookie(req: Request): string | null {
  const cookie = (req as Request & { cookies?: Record<string, string> }).cookies?.[REFRESH_COOKIE];
  return cookie || null;
}

export function parseRefreshToken(value: string | null | undefined): { sessionId: string; secret: string } | null {
  if (!value) return null;
  const dot = value.indexOf('.');
  if (dot <= 0) return null;
  const sessionId = value.slice(0, dot);
  const secret = value.slice(dot + 1);
  if (!sessionId || !secret) return null;
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return null;
  return { sessionId, secret };
}
