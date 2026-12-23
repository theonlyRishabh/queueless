import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@queueless/database';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { AppException } from './app-exception';

function codeForStatus(status: number): string {
  switch (status) {
    case 400:
      return 'BAD_REQUEST';
    case 401:
      return 'UNAUTHENTICATED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 405:
      return 'METHOD_NOT_ALLOWED';
    case 409:
      return 'CONFLICT';
    case 422:
      return 'UNPROCESSABLE_ENTITY';
    case 429:
      return 'RATE_LIMITED';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_FAILED';
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception;
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request & { requestId?: string }>();
    const res = ctx.getResponse<Response>();

    const headerRequestId = req.headers['x-request-id'];
    const requestId =
      req.requestId ?? (typeof headerRequestId === 'string' ? headerRequestId : Array.isArray(headerRequestId) ? headerRequestId[0] : undefined) ?? randomUUID();
    req.requestId = requestId;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'Something went wrong on our side. Please try again in a moment.';
    let details: unknown;

    if (exception instanceof AppException) {
      status = exception.getStatus();
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
        code = codeForStatus(status);
      } else if (response && typeof response === 'object') {
        const body = response as Record<string, unknown>;
        const rawMessage = body.message;
        message = Array.isArray(rawMessage) ? rawMessage.join('; ') : typeof rawMessage === 'string' ? rawMessage : exception.message;
        details = body.errors ?? undefined;
        if (status === 429) {
          code = 'RATE_LIMITED';
          message = 'Too many requests. Please slow down and try again shortly.';
        } else if (status === 404) {
          code = 'NOT_FOUND';
        } else {
          code = codeForStatus(status);
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = 'A record with these details already exists.';
        details = { fields: exception.meta?.target };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        code = 'NOT_FOUND';
        message = 'The requested record was not found.';
      } else if (exception.code === 'P2003') {
        status = HttpStatus.BAD_REQUEST;
        code = 'INVALID_REFERENCE';
        message = 'A related record is missing or still in use.';
      } else {
        status = HttpStatus.BAD_REQUEST;
        code = 'DATABASE_ERROR';
        message = 'The request could not be completed because of a data conflict.';
      }
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      status = HttpStatus.BAD_REQUEST;
      code = 'INVALID_REQUEST';
      message = 'The request contained invalid data.';
    }

    if (status >= 500) {
      this.logger.error(
        `${req.method} ${req.originalUrl ?? req.url} -> ${status} [${requestId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (!res.headersSent) {
      res.setHeader('x-request-id', requestId);
      res.status(status).json({
        statusCode: status,
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        requestId,
      });
    }
  }
}
