import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { pino } from 'pino';
import { loadConfig } from '@atlas365/configuration';
import { createDatabase, type DatabaseHandle } from '@atlas365/database';
import { SecretBox } from '@atlas365/security';
import type { StreamEvent } from '@atlas365/shared-types';
import { createApp } from '../src/bootstrap.js';
import type { EntraTokenVerifier } from '../src/auth/entra-token-verifier.js';
import { parseSse } from '../../../tests/support/sse.js';

export const TEST_SECRETS_KEY = SecretBox.generateKey();

export interface TestApp {
  app: NestExpressApplication;
  baseUrl: string;
  database: DatabaseHandle;
  close(): Promise<void>;
}

export async function startTestApp(
  env: Record<string, string> = {},
  options: { entraVerifier?: EntraTokenVerifier; dataDir?: string } = {},
): Promise<TestApp> {
  const config = loadConfig({
    NODE_ENV: 'test',
    ATLAS_ENVIRONMENT: 'test',
    AUTH_MODE: 'development',
    DATABASE_DRIVER: 'pglite',
    ATLAS_SECRETS_KEY: TEST_SECRETS_KEY,
    OUTBOUND_PRIVATE_HOST_ALLOWLIST: '127.0.0.1',
    RATE_LIMIT_PER_MINUTE: '10000',
    CHAT_RATE_LIMIT_PER_MINUTE: '10000',
    ...env,
  });
  const database = await createDatabase({ driver: 'pglite', dataDir: options.dataDir });
  const app = await createApp({
    config,
    logger: pino({ level: 'silent' }),
    database,
    httpLogging: false,
    ...(options.entraVerifier ? { entraVerifier: options.entraVerifier } : {}),
  });
  await app.listen(0, '127.0.0.1');
  const port = (app.getHttpServer().address() as AddressInfo).port;
  return {
    app,
    baseUrl: `http://127.0.0.1:${port}/api`,
    database,
    close: () => app.close(),
  };
}

export interface ApiClient {
  json<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<{ status: number; body: T }>;
  stream(
    path: string,
    body: unknown,
    signal?: AbortSignal,
  ): Promise<{ status: number; events: StreamEvent[]; raw: string }>;
}

export function apiClient(baseUrl: string, headers: Record<string, string> = {}): ApiClient {
  return {
    async json(method, path, body) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : undefined } as never;
    },
    async stream(path, body, signal) {
      const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal,
      });
      const raw = await res.text();
      const isSse = res.headers.get('content-type')?.startsWith('text/event-stream');
      return { status: res.status, events: isSse ? parseSse(raw) : [], raw };
    },
  };
}

export function eventsOfType<T extends StreamEvent['type']>(
  events: StreamEvent[],
  type: T,
): Extract<StreamEvent, { type: T }>[] {
  return events.filter((e): e is Extract<StreamEvent, { type: T }> => e.type === type);
}
