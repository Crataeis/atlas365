import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FilesystemStorage,
  ObjectNotFoundError,
  S3Storage,
  createObjectStorage,
} from './storage.js';
import { startFakeS3Server, type FakeS3Server } from '../../../tests/support/fake-s3-server.js';

describe('S3Storage', () => {
  let s3: FakeS3Server;
  let storage: S3Storage;

  beforeAll(async () => {
    s3 = await startFakeS3Server();
  });
  afterAll(() => s3.close());

  beforeEach(() => {
    vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIATESTEXAMPLE');
    vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-key');
    vi.stubEnv('AWS_SESSION_TOKEN', '');
    s3.reset();
    storage = new S3Storage({
      bucket: 'atlas365-documents',
      region: 'eu-de',
      endpoint: s3.url,
      forcePathStyle: true,
      keyPrefix: 'atlas365/',
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('stores, reads and deletes objects under the key prefix', async () => {
    const data = new TextEncoder().encode('%PDF-1.7 original document');
    await storage.put('documents/abc/v1-0123456789abcdef.pdf', data);

    expect([...s3.objects.keys()]).toEqual([
      '/atlas365-documents/atlas365/documents/abc/v1-0123456789abcdef.pdf',
    ]);
    expect(await storage.get('documents/abc/v1-0123456789abcdef.pdf')).toEqual(data);

    await storage.delete('documents/abc/v1-0123456789abcdef.pdf');
    expect(s3.objects.size).toBe(0);
  });

  it('signs requests with Signature V4 for the configured region and a signed payload hash', async () => {
    const data = new TextEncoder().encode('content');
    await storage.put('documents/a/v1.txt', data);

    const put = s3.requests[0]!;
    expect(put.method).toBe('PUT');
    expect(put.headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIATESTEXAMPLE\/\d{8}\/eu-de\/s3\/aws4_request, SignedHeaders=[a-z0-9;-]+, Signature=[0-9a-f]{64}$/,
    );
    // The payload hash is signed (no streaming or unsigned payloads, which not every
    // S3-compatible service accepts).
    expect(put.headers['x-amz-content-sha256']).toBe(
      createHash('sha256').update(data).digest('hex'),
    );
    expect(put.body.equals(Buffer.from(data))).toBe(true);
  });

  it('does not send the optional CRC checksums that S3-compatible services may reject', async () => {
    await storage.put('documents/a/v1.txt', new TextEncoder().encode('content'));
    await storage.get('documents/a/v1.txt');

    for (const request of s3.requests) {
      const names = Object.keys(request.headers);
      expect(names.filter((n) => n.startsWith('x-amz-checksum-'))).toEqual([]);
      expect(names).not.toContain('x-amz-sdk-checksum-algorithm');
      expect(names).not.toContain('x-amz-checksum-mode');
    }
  });

  it('reports a missing object as ObjectNotFoundError', async () => {
    await expect(storage.get('documents/missing/v1.pdf')).rejects.toBeInstanceOf(
      ObjectNotFoundError,
    );
  });

  it('passes other errors through unchanged', async () => {
    s3.denyAll = true;
    const failure = storage.get('documents/a/v1.txt');
    await expect(failure).rejects.toThrow();
    await expect(failure).rejects.not.toBeInstanceOf(ObjectNotFoundError);
    await expect(storage.put('documents/a/v1.txt', new Uint8Array([1]))).rejects.toThrow();
  });

  it('rejects unsafe keys before sending a request', async () => {
    for (const key of ['../secrets', '/documents/a', 'documents/a b', 'documents/..%2f']) {
      await expect(storage.get(key)).rejects.toThrow('Invalid storage key');
    }
    expect(s3.requests).toEqual([]);
  });
});

describe('FilesystemStorage', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'atlas365-fs-storage-'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reports a missing object as ObjectNotFoundError', async () => {
    await expect(new FilesystemStorage(dir).get('documents/none.pdf')).rejects.toBeInstanceOf(
      ObjectNotFoundError,
    );
  });

  it('rejects keys outside the storage directory', async () => {
    await expect(new FilesystemStorage(dir).put('../outside', new Uint8Array())).rejects.toThrow(
      'Invalid storage key',
    );
  });
});

describe('createObjectStorage', () => {
  it('selects the driver from the configuration', () => {
    expect(createObjectStorage({ driver: 'filesystem', dir: '.data/x' })).toBeInstanceOf(
      FilesystemStorage,
    );
    expect(
      createObjectStorage({ driver: 's3', bucket: 'b-1', region: 'eu-de', endpoint: undefined }),
    ).toBeInstanceOf(S3Storage);
  });
});
