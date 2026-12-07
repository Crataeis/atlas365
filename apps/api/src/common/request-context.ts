import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AppRole, AuthMode, Permission } from '@atlas365/shared-types';

export interface AuthenticatedUser {
  id: string;
  displayName: string;
  email: string | null;
  roles: AppRole[];
  permissions: ReadonlySet<Permission>;
  authMode: AuthMode;
}

export interface RequestContextData {
  correlationId: string;
  user?: AuthenticatedUser;
  ip?: string;
}

const storage = new AsyncLocalStorage<RequestContextData>();

export const RequestContext = {
  run<T>(data: RequestContextData, fn: () => T): T {
    return storage.run(data, fn);
  },
  get(): RequestContextData | undefined {
    return storage.getStore();
  },
  correlationId(): string | undefined {
    return storage.getStore()?.correlationId;
  },
};

declare module 'express-serve-static-core' {
  interface Request {
    correlationId?: string;
    user?: AuthenticatedUser;
  }
}

const VALID_ID = /^[A-Za-z0-9._-]{8,128}$/;

/**
 * Assigns a correlation id to every request (accepting a well-formed inbound `x-correlation-id`),
 * returns it in the response and makes it available to services, logs and audit records so a
 * research request can be traced across API, AI provider, MCP tools and knowledge engine.
 */
export function correlationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.header('x-correlation-id');
  const correlationId = inbound && VALID_ID.test(inbound) ? inbound : randomUUID();
  req.correlationId = correlationId;
  res.setHeader('x-correlation-id', correlationId);
  RequestContext.run({ correlationId, ip: req.ip }, () => next());
}
