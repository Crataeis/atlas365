import type { LoggerService } from '@nestjs/common';
import { pino, type Logger } from 'pino';
import { RequestContext } from './request-context.js';

/**
 * Structured JSON logging. Authorization headers, cookies and secret-like fields are redacted.
 * Conversation content is never logged by application code (see LOG_CONVERSATION_CONTENT).
 */
export function createLogger(level: string, pretty = false): Logger {
  return pino({
    level,
    base: { service: 'atlas365-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        '*.apiKey',
        '*.secret',
        '*.password',
        '*.token',
      ],
      censor: '[REDACTED]',
    },
    mixin() {
      const ctx = RequestContext.get();
      return ctx ? { correlationId: ctx.correlationId, userId: ctx.user?.id } : {};
    },
    ...(pretty ? { transport: undefined } : {}),
  });
}

/** Adapts pino to the NestJS LoggerService interface. */
export class PinoNestLogger implements LoggerService {
  constructor(private readonly logger: Logger) {}

  private write(
    level: 'info' | 'error' | 'warn' | 'debug' | 'trace',
    message: unknown,
    params: unknown[],
  ) {
    const context =
      typeof params[params.length - 1] === 'string'
        ? (params[params.length - 1] as string)
        : undefined;
    if (message instanceof Error) {
      this.logger[level]({ context, err: message }, message.message);
    } else if (typeof message === 'object' && message !== null) {
      this.logger[level]({ context, ...(message as object) });
    } else {
      const stack =
        level === 'error' && typeof params[0] === 'string' && params.length > 1
          ? params[0]
          : undefined;
      this.logger[level]({ context, ...(stack ? { stack } : {}) }, String(message));
    }
  }

  log(message: unknown, ...params: unknown[]) {
    this.write('info', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.write('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.write('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.write('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]) {
    this.write('trace', message, params);
  }
}
