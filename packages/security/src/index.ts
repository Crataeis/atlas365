import { createHash } from 'node:crypto';

export * from './outbound.js';
export * from './secret-box.js';
export * from './redaction.js';
export * from './untrusted-content.js';

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}
