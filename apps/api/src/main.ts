import { SwaggerModule } from '@nestjs/swagger';
import { ConfigurationError, loadConfig } from '@atlas365/configuration';
import { buildOpenApiDocument, createApp } from './bootstrap.js';
import { createLogger } from './common/logger.js';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigurationError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
  const logger = createLogger(config.logging.level);

  if (config.auth.mode === 'development') {
    logger.warn(
      'DEVELOPMENT AUTHENTICATION IS ENABLED. Every request runs as the configured development user. Never use this mode with real data.',
    );
  }

  const app = await createApp({ config, logger });
  if (!config.isProduction) {
    SwaggerModule.setup('api/docs', app, () => buildOpenApiDocument(app), {
      jsonDocumentUrl: 'api/docs/openapi.json',
    });
  }
  await app.listen(config.api.port, config.api.host);
  logger.info(
    { port: config.api.port, environment: config.environment, database: config.database.driver },
    'Atlas365 API started',
  );
}

void main();
