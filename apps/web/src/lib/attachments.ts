import { ATTACHMENT_EXTENSIONS, MAX_ATTACHMENT_BYTES } from '@atlas365/shared-types';
import { formatBytes } from './format';

export const ATTACHMENT_ACCEPT = ATTACHMENT_EXTENSIONS.join(',');
export const MAX_ATTACHMENTS_PER_MESSAGE = 5;

/** Returns an error message when the file cannot be attached, otherwise `null`. */
export function validateAttachment(file: Pick<File, 'name' | 'size'>): string | null {
  const dot = file.name.lastIndexOf('.');
  const ext = dot === -1 ? '' : file.name.slice(dot).toLowerCase();
  if (!(ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext)) {
    return `“${file.name}” is not a supported file type. Supported: ${ATTACHMENT_EXTENSIONS.join(', ')}.`;
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return `“${file.name}” is ${formatBytes(file.size)}; the maximum is ${formatBytes(MAX_ATTACHMENT_BYTES)}.`;
  }
  if (file.size === 0) return `“${file.name}” is empty.`;
  return null;
}
