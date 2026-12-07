import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validates a value with a Zod schema, throwing a 400 with readable messages on failure. */
export function parseOrThrow<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new BadRequestException(
      result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`),
    );
  }
  return result.data;
}

export function toIso(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertUuid(value: string, name = 'id'): string {
  if (!UUID.test(value)) throw new BadRequestException(`${name} must be a UUID`);
  return value;
}
