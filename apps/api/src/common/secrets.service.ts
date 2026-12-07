import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import type { AtlasConfig } from '@atlas365/configuration';
import { SecretBox } from '@atlas365/security';
import { ATLAS_CONFIG, LOGGER } from './tokens.js';

/**
 * Encrypts and decrypts secrets stored in the database (AI provider keys, MCP credentials).
 * Plain-text secrets are never returned by the API and never logged.
 *
 * In production ATLAS_SECRETS_KEY is mandatory (enforced by configuration validation). For local
 * development only, a key is generated once and stored in `.data/dev-secrets.key`.
 */
@Injectable()
export class SecretsService {
  private readonly box: SecretBox;

  constructor(@Inject(ATLAS_CONFIG) config: AtlasConfig, @Inject(LOGGER) logger: Logger) {
    if (config.secretsKey) {
      this.box = new SecretBox(config.secretsKey);
      return;
    }
    if (config.isProduction) throw new Error('ATLAS_SECRETS_KEY is required in production');
    const file = resolve(process.cwd(), '.data', 'dev-secrets.key');
    let key: string;
    if (existsSync(file)) {
      key = readFileSync(file, 'utf8').trim();
    } else {
      key = SecretBox.generateKey();
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, key, { mode: 0o600 });
      logger.warn({ file }, 'ATLAS_SECRETS_KEY not set: generated a development-only secrets key');
    }
    this.box = new SecretBox(key);
  }

  encrypt(plaintext: string, context: string): string {
    return this.box.encrypt(plaintext, context);
  }

  decrypt(payload: string, context: string): string {
    return this.box.decrypt(payload, context);
  }
}
