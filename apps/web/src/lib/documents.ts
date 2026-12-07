import { DOCUMENT_EXTENSIONS, MAX_DOCUMENT_BYTES } from '@atlas365/shared-types';
import { formatBytes } from './format';

export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.join(',');

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

/** Returns an error message when the file cannot be uploaded as a knowledge document. */
export function validateDocumentFile(file: Pick<File, 'name' | 'size'>): string | null {
  if (!(DOCUMENT_EXTENSIONS as readonly string[]).includes(fileExtension(file.name))) {
    return `“${file.name}” is not a supported file type. Supported: ${DOCUMENT_EXTENSIONS.join(', ')}.`;
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return `“${file.name}” is ${formatBytes(file.size)}; the maximum is ${formatBytes(MAX_DOCUMENT_BYTES)}.`;
  }
  if (file.size === 0) return `“${file.name}” is empty.`;
  return null;
}

/** Shortened content hash for display (the full hash is shown as a tooltip). */
export function shortHash(hash: string, length = 12): string {
  const value = hash.includes(':') ? hash.slice(hash.indexOf(':') + 1) : hash;
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

/** Saves a blob as a file download in the browser. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** True for a valid calendar date in YYYY-MM-DD form (as produced by date inputs). */
export function isIsoDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
  );
}
