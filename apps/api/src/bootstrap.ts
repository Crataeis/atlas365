import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { AppModule, type AppModuleOptions } from './app.module.js';
import { PinoNestLogger } from './common/logger.js';
import { correlationMiddleware } from './common/request-context.js';

export const API_PREFIX = 'api';

/** Creates and configures the Nest application (shared by main.ts, the OpenAPI export and tests). */
export async function createApp(
  options: AppModuleOptions & { httpLogging?: boolean },
): Promise<NestExpressApplication> {
  const { config, logger } = options;
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(options), {
    logger: new PinoNestLogger(logger),
    bodyParser: false,
  });
  app.set('trust proxy', config.api.trustProxy);
  app.disable('x-powered-by');
  app.use(correlationMiddleware);
  if (options.httpLogging !== false) {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => (req as { correlationId?: string }).correlationId ?? 'unknown',
        // Request bodies are never logged (they contain conversation content).
        serializers: {
          req: (req: { method: string; url: string; id: string }) => ({
            method: req.method,
            url: req.url.split('?')[0],
            id: req.id,
          }),
          res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
        },
        autoLogging: { ignore: (req) => (req.url ?? '').startsWith('/api/health') },
      }),
    );
  }
  app.useBodyParser('json', { limit: '256kb' });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // Swagger UI needs inline styles/scripts on /api/docs only.
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      strictTransportSecurity: config.isProduction
        ? { maxAge: 31536000, includeSubDomains: true }
        : false,
    }),
  );
  app.enableCors({
    origin: config.api.webOrigins,
    credentials: false,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Correlation-Id'],
    exposedHeaders: ['X-Correlation-Id'],
    maxAge: 600,
  });
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const doc = new DocumentBuilder()
    .setTitle('Atlas365 API')
    .setDescription('Microsoft 365 Intelligence & Compliance Platform — REST API')
    .setVersion('0.1.0')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Microsoft Entra ID access token',
    })
    .addSecurityRequirements('bearer')
    .build();
  return SwaggerModule.createDocument(app, doc);
}
