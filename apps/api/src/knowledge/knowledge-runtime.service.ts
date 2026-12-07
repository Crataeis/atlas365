import { Inject, Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { redisTlsOptions, type AtlasConfig } from '@atlas365/configuration';
import { frameworkChunkingOptions } from '@atlas365/compliance-engine';
import { eq, syncHistory, type DatabaseHandle } from '@atlas365/database';
import {
  createObjectStorage,
  createEmbedderResolver,
  ingestDocumentVersion,
  type EmbedderResolver,
  type IngestionContext,
} from '@atlas365/knowledge-engine';
import type { FetchLike, OutboundPolicy } from '@atlas365/security';
import { SecretsService } from '../common/secrets.service.js';
import {
  AI_FETCH_OVERRIDE,
  ATLAS_CONFIG,
  DATABASE,
  LOGGER,
  OUTBOUND_POLICY,
} from '../common/tokens.js';

export const INGESTION_QUEUE = 'atlas365-ingestion';

export interface IngestionJob {
  versionId: string;
  runId: string;
}

/**
 * Knowledge engine runtime for the API: storage, embedder resolution and the ingestion queue.
 *
 * With REDIS_URL configured, ingestion jobs go to BullMQ and are processed by the worker. Without
 * Redis (local development with the embedded database), jobs run in-process, one at a time, so the
 * platform works without additional infrastructure.
 */
@Injectable()
export class KnowledgeRuntime implements OnModuleInit, OnApplicationShutdown {
  readonly context: IngestionContext;
  readonly resolveEmbedder: EmbedderResolver;
  private queue: Queue | null = null;
  private redis: Redis | null = null;
  private chain: Promise<void> = Promise.resolve();
  private pending = 0;

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(ATLAS_CONFIG) private readonly config: AtlasConfig,
    @Inject(OUTBOUND_POLICY) readonly policy: OutboundPolicy,
    @Inject(AI_FETCH_OVERRIDE) private readonly aiFetch: FetchLike | null,
    @Inject(LOGGER) private readonly logger: Logger,
    secrets: SecretsService,
  ) {
    this.resolveEmbedder = createEmbedderResolver({
      db: database.db,
      policy,
      decryptSecret: (payload, context) => secrets.decrypt(payload, context),
      ...(aiFetch ? { fetch: aiFetch } : {}),
    });
    this.context = {
      db: database.db,
      storage: createObjectStorage(config.storage),
      resolveEmbedder: this.resolveEmbedder,
      chunkingOptions: (documentId) => frameworkChunkingOptions(database.db, documentId),
    };
  }

  get mode(): 'queue' | 'in-process' {
    return this.queue ? 'queue' : 'in-process';
  }

  onModuleInit(): void {
    if (this.config.redisUrl) {
      this.redis = new Redis(this.config.redisUrl, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
        ...redisTlsOptions(this.config.redisTlsCa),
      });
      this.queue = new Queue(INGESTION_QUEUE, { connection: this.redis });
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue?.close();
    await this.redis?.quit().catch(() => undefined);
  }

  /** Queues a document version for ingestion. */
  async enqueue(job: IngestionJob): Promise<void> {
    if (this.queue) {
      await this.queue.add('ingest', job, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      });
      return;
    }
    this.pending++;
    this.chain = this.chain
      .then(async () => {
        const outcome = await ingestDocumentVersion(this.context, job.versionId, job.runId);
        this.logger.info(
          {
            versionId: job.versionId,
            status: outcome.status,
            chunks: outcome.chunks,
            embedded: outcome.embedded,
          },
          'Document ingestion finished',
        );
      })
      .catch(async (error) => {
        this.logger.error({ err: error, versionId: job.versionId }, 'Document ingestion crashed');
        await this.database.db
          .update(syncHistory)
          .set({
            status: 'failed',
            finishedAt: new Date(),
            error: error instanceof Error ? error.message : String(error),
          })
          .where(eq(syncHistory.id, job.runId))
          .catch(() => undefined);
      })
      .finally(() => {
        this.pending--;
      });
  }

  /** Resolves when all in-process jobs have finished (used by tests and graceful shutdown). */
  async idle(): Promise<void> {
    while (this.pending > 0) await this.chain;
  }
}
