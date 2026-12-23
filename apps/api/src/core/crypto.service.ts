import { Injectable } from '@nestjs/common';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { AppConfigService } from './config.service';

export interface AccessTokenPayload {
  sub: string;
  sid: string;
  typ: 'access';
}

@Injectable()
export class CryptoService {
  constructor(private readonly config: AppConfigService) {}

  /** URL-safe random string. */
  randomToken(bytes = 24): string {
    return randomBytes(bytes).toString('base64url');
  }

  /** Short, URL-friendly public identifier (e.g. queue or display public id). */
  randomId(length = 10): string {
    return randomBytes(length).toString('base64url').replace(/[-_]/g, 'x').slice(0, length);
  }

  uuid(): string {
    return randomUUID();
  }

  sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  safeEqual(a: string, b: string): boolean {
    const ab = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ab.length !== bb.length) return false;
    return timingSafeEqual(ab, bb);
  }

  async hashPassword(password: string): Promise<string> {
    return bcrypt.hash(password, 10);
  }

  async verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
    if (!hash) return false;
    try {
      return await bcrypt.compare(password, hash);
    } catch {
      return false;
    }
  }

  signAccessToken(payload: { sub: string; sid: string }): string {
    const body: AccessTokenPayload = { sub: payload.sub, sid: payload.sid, typ: 'access' };
    return jwt.sign(body, this.config.jwtSecret, { expiresIn: this.config.accessTokenTtlSeconds });
  }

  verifyAccessToken(token: string): AccessTokenPayload | null {
    try {
      const decoded = jwt.verify(token, this.config.jwtSecret);
      if (!decoded || typeof decoded !== 'object') return null;
      const payload = decoded as Partial<AccessTokenPayload>;
      if (payload.typ !== 'access' || typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
      return { sub: payload.sub, sid: payload.sid, typ: 'access' };
    } catch {
      return null;
    }
  }

  /** View-only capability token for a ticket link (allows viewing, never cancelling). */
  ticketViewToken(publicId: string): string {
    return createHmac('sha256', this.config.sessionSecret).update(`ticket-view:${publicId}`).digest('base64url').slice(0, 24);
  }

  verifyTicketViewToken(publicId: string, token: string | null | undefined): boolean {
    if (!token) return false;
    return this.safeEqual(this.ticketViewToken(publicId), token);
  }

  hmacSha256Hex(value: string, secret: string): string {
    return createHmac('sha256', secret).update(value).digest('hex');
  }
}
