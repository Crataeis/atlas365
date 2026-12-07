/**
 * Detection and redaction of credentials in text before it leaves the platform (for example
 * before user content is sent to an AI provider, or before values are written to logs).
 *
 * The detectors are intentionally conservative pattern matches. They reduce accidental leakage;
 * they are not a data-loss-prevention system.
 */

export interface SecretDetector {
  type: string;
  pattern: RegExp;
  /** Index of the capture group holding the secret value; 0 means the whole match. */
  group?: number;
}

export const SECRET_DETECTORS: readonly SecretDetector[] = [
  {
    type: 'private-key',
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  },
  { type: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  // Microsoft Entra ID client secrets (current format contains "Q~" after a short prefix).
  { type: 'entra-client-secret', pattern: /\b[A-Za-z0-9_~.-]{3}\dQ~[A-Za-z0-9_~.-]{31,34}\b/g },
  { type: 'github-token', pattern: /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}\b/g },
  { type: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { type: 'openai-key', pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g },
  { type: 'slack-token', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { type: 'azure-sas-signature', pattern: /([?&]sig=)([A-Za-z0-9%+/=]{20,})/g, group: 2 },
  {
    type: 'connection-string-secret',
    pattern: /\b((?:AccountKey|SharedAccessKey|Password|Pwd|ClientSecret)\s*=\s*)([^;'"\s]{6,})/gi,
    group: 2,
  },
  { type: 'bearer-token', pattern: /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{20,})/g, group: 2 },
  {
    type: 'assigned-secret',
    pattern:
      /\b((?:api[_-]?key|client[_-]?secret|secret|password|passwd|access[_-]?token|refresh[_-]?token)["']?\s*[:=]\s*["']?)([^\s"',;]{8,})/gi,
    group: 2,
  },
];

export interface RedactionResult {
  text: string;
  findings: { type: string; count: number }[];
  redactedCount: number;
}

export function redactSecrets(
  text: string,
  detectors: readonly SecretDetector[] = SECRET_DETECTORS,
): RedactionResult {
  const counts = new Map<string, number>();
  let out = text;
  for (const d of detectors) {
    out = out.replace(d.pattern, (...args: unknown[]) => {
      const match = args[0] as string;
      const value = d.group ? (args[d.group] as string | undefined) : match;
      if (!value || value.includes('[REDACTED')) return match;
      counts.set(d.type, (counts.get(d.type) ?? 0) + 1);
      const replacement = `[REDACTED:${d.type}]`;
      return d.group ? match.replace(value, replacement) : replacement;
    });
  }
  const findings = [...counts.entries()].map(([type, count]) => ({ type, count }));
  return { text: out, findings, redactedCount: findings.reduce((s, f) => s + f.count, 0) };
}

/** Removes secret-like values from structured data before logging (keys matched by name). */
export function redactObject<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactSecrets(value).text as T;
  if (Array.isArray(value)) return value.map((v) => redactObject(v, depth + 1)) as T;
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = /secret|password|token|api[_-]?key|authorization|cookie/i.test(k)
        ? '[REDACTED]'
        : redactObject(v, depth + 1);
    }
    return out as T;
  }
  return value;
}
