/** Parses an optional numeric input: empty → null, invalid → undefined. */
export function parseOptionalNumber(
  value: string,
  { integer = false } = {},
): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return undefined;
  if (integer && !Number.isInteger(n)) return undefined;
  return n;
}

export function numberToInput(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export const ENV_VAR_PATTERN = /^[A-Z_][A-Z0-9_]{0,127}$/;

/** Merges client-side and API validation messages for a field (client-side wins). */
export function fieldMessage(
  client: Partial<Record<string, string>>,
  server: Partial<Record<string, string>>,
  field: string,
): { validationMessage?: string; validationState?: 'error' } {
  const message = client[field] ?? server[field];
  return message ? { validationMessage: message, validationState: 'error' } : {};
}
