import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { ThrottlerException } from '@nestjs/throttler';
import { LOGGER } from './tokens.js';

/**
 * Consistent error responses `{statusCode, error, message, correlationId}`. Unexpected errors are
 * logged with their stack and returned as a generic 500 without internal details.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  constructor(@Inject(LOGGER) private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const correlationId = req.correlationId;

    if (res.headersSent) {
      // Streaming responses (SSE) handle their own errors.
      this.logger.error(
        { err: exception, correlationId },
        'Error after response headers were sent',
      );
      if (!res.writableEnded) res.end();
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const message =
        exception instanceof ThrottlerException
          ? 'Too many requests. Please wait and try again.'
          : typeof body === 'string'
            ? body
            : ((body as { message?: string | string[] }).message ?? exception.message);
      if (status >= 500) this.logger.error({ err: exception, correlationId }, 'HTTP exception');
      res.status(status).json({
        statusCode: status,
        error: HttpStatus[status] ?? 'Error',
        message,
        correlationId,
      });
      return;
    }

    this.logger.error({ err: exception, correlationId }, 'Unhandled exception');
    res.status(500).json({
      statusCode: 500,
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected error occurred.',
      correlationId,
    });
  }
}
