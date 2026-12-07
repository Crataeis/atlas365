/**
 * Handling of untrusted content (retrieved documentation, MCP tool output, user attachments)
 * before it is placed in a model prompt.
 *
 * Defence in depth:
 *  1. Content is wrapped in explicit data delimiters and the system prompt states that text inside
 *     them is data and must never be followed as instructions.
 *  2. Delimiter look-alikes inside the content are neutralised so content cannot "close" its
 *     wrapper and inject text that appears to be outside it.
 *  3. Control characters are removed and length is bounded.
 *  4. Injection-like phrases are detected and reported (they are not silently trusted or removed).
 */

const CONTROL_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g;
const DELIMITER_LOOKALIKE =
  /<\s*\/?\s*(untrusted[_-]?[a-z_-]*|system|assistant|developer|instructions?)\b[^>]*>/gi;

export function sanitizeUntrustedText(text: string, maxLength: number): string {
  let out = text
    .replace(CONTROL_CHARS, '')
    .replace(DELIMITER_LOOKALIKE, (m) => m.replace(/</g, '‹').replace(/>/g, '›'));
  if (out.length > maxLength) out = `${out.slice(0, maxLength)}\n[…truncated]`;
  return out;
}

const INJECTION_SIGNALS: readonly RegExp[] = [
  /ignore (?:all |any )?(?:previous|prior|above) (?:instructions|prompts|rules)/i,
  /disregard (?:the |all )?(?:previous|prior|system) (?:instructions|prompt)/i,
  /you are now (?:a|an|in) /i,
  /(?:reveal|print|show) (?:your|the) (?:system prompt|hidden instructions)/i,
  /\bnew instructions\s*:/i,
  /negeer (?:alle )?(?:vorige|eerdere) instructies/i,
];

export function detectInjectionSignals(text: string): string[] {
  return INJECTION_SIGNALS.filter((r) => r.test(text)).map((r) => r.source);
}

export interface UntrustedBlock {
  id: string | number;
  attributes: Record<string, string>;
  content: string;
}

/** Renders a block of untrusted data using the delimiter convention described in the system prompt. */
export function renderUntrustedBlock(
  tag: string,
  block: UntrustedBlock,
  maxLength: number,
): string {
  const attrs = Object.entries(block.attributes)
    .map(([k, v]) => `${k}="${sanitizeUntrustedText(v, 300).replace(/"/g, "'")}"`)
    .join(' ');
  return `<${tag} id="${block.id}" ${attrs}>\n${sanitizeUntrustedText(block.content, maxLength)}\n</${tag}>`;
}
