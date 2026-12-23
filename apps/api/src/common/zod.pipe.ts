import { PipeTransform } from '@nestjs/common';
import type { ZodTypeAny } from 'zod';
import { AppException } from './app-exception';

export class ZodPipe<T extends ZodTypeAny> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown): unknown {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    }));
    const first = issues[0];
    const message = first ? (first.path ? `${first.message}` : first.message) : 'Please check your input and try again.';
    throw new AppException('VALIDATION_ERROR', message, 400, { issues });
  }
}

export function ZBody<T extends ZodTypeAny>(schema: T): ZodPipe<T> {
  return new ZodPipe(schema);
}

export function ZQuery<T extends ZodTypeAny>(schema: T): ZodPipe<T> {
  return new ZodPipe(schema);
}

export function ZParam<T extends ZodTypeAny>(schema: T): ZodPipe<T> {
  return new ZodPipe(schema);
}
