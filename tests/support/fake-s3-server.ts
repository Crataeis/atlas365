/**
 * Minimal path-style S3 test double: PUT, GET and DELETE of objects with S3 XML errors. It records
 * every request (headers and body) so tests can check signing and headers. It does not verify
 * signatures; the AWS SDK's own signing is relied on for that.
 */
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RecordedS3Request {
  method: string;
  /** Decoded path, e.g. /bucket/prefix/key. */
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

export interface FakeS3Server {
  url: string;
  /** Keyed by decoded path (/bucket/key). */
  objects: Map<string, Buffer>;
  requests: RecordedS3Request[];
  /** When true every request fails with 403 AccessDenied. */
  denyAll: boolean;
  reset(): void;
  close(): Promise<void>;
}

export async function startFakeS3Server(): Promise<FakeS3Server> {
  const state = {
    objects: new Map<string, Buffer>(),
    requests: [] as RecordedS3Request[],
    denyAll: false,
  };
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      state.requests.push({ method: req.method ?? '', path, headers: req.headers, body });
      const error = (status: number, code: string) => {
        res.writeHead(status, { 'content-type': 'application/xml' });
        res.end(
          `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${code}</Message><RequestId>1</RequestId></Error>`,
        );
      };
      if (state.denyAll) return error(403, 'AccessDenied');
      if (req.method === 'PUT') {
        state.objects.set(path, body);
        res.writeHead(200, { etag: '"1"' });
        return res.end();
      }
      if (req.method === 'GET') {
        const object = state.objects.get(path);
        if (!object) return error(404, 'NoSuchKey');
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': object.length,
        });
        return res.end(object);
      }
      if (req.method === 'DELETE') {
        state.objects.delete(path);
        res.writeHead(204);
        return res.end();
      }
      error(405, 'MethodNotAllowed');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const fake: FakeS3Server = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    objects: state.objects,
    requests: state.requests,
    get denyAll() {
      return state.denyAll;
    },
    set denyAll(v: boolean) {
      state.denyAll = v;
    },
    reset() {
      state.objects.clear();
      state.requests.length = 0;
      state.denyAll = false;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
  return fake;
}
