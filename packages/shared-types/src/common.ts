import { z } from 'zod';

/** ISO-8601 UTC timestamp string as returned by the API. */
export const isoDateTime = z.string().describe('ISO-8601 UTC timestamp');

export const uuid = z.uuid();

export const paginationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PaginationQuery = z.infer<typeof paginationQuery>;

export const apiErrorSchema = z.object({
  statusCode: z.number(),
  error: z.string(),
  message: z.union([z.string(), z.array(z.string())]),
  correlationId: z.string().optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

/** Supported conversation languages. `auto` follows the language of the user message. */
export const languageSchema = z.enum(['auto', 'en', 'nl']);
export type Language = z.infer<typeof languageSchema>;
