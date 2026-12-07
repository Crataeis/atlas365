/**
 * Atlas365 background worker (BullMQ on Redis).
 *
 * Phase 1 jobs:
 *  - mcp-health-check: connection status and last successful connection of MCP servers
 *  - retention-cleanup: applies conversation / research run / audit log retention settings
 *
 * Future phases add source synchronisation and document ingestion queues here.
 */
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { pino } from 'pino';
import { ConfigurationError, loadWorkerConfig, redisTlsOptions } from '@atlas365/configuration';
import { createDatabase } from '@atlas365/database';
import { SecretBox } from '@atlas365/security';
import { frameworkChunkingOptions } from '@atlas365/compliance-engine';
import {
  createObjectStorage,
  createEmbedderResolver,
  ingestDocumentVersion,
  type IngestionContext,
} from '@atlas365/knowledge-engine';
import {
  createFeedFetcher,
  createLearnPageFetcher,
  dueIntelligenceSources,
  syncIntelligenceSource,
} from '@atlas365/intelligence-engine';
import {
  runDueWebsiteSyncs,
  runMcpHealthCheck,
  runRetentionCleanup,
  type JobContext,
} from './jobs.js';

const QUEUE = 'atlas365-maintenance';
/** Must match INGESTION_QUEUE in the API. */
const INGESTION_QUEUE = 'atlas365-ingestion';

let config;
try {
  config = loadWorkerConfig();
} catch (error) {
  if (error instanceof ConfigurationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

const logger = pino({
  level: config.logLevel,
  base: { service: 'atlas365-worker' },
  timestamp: pino.stdTimeFunctions.isoTime,
});
if (!config.secretsKey) {
  logger.warn('ATLAS_SECRETS_KEY not set: MCP servers with credentials cannot be health-checked');
}
const database = await createDatabase({
  driver: 'postgres',
  url: config.database.url,
  poolMax: 3,
  ssl: config.database.ssl,
  sslCa: config.database.sslCa,
});
const ctx: JobContext = {
  db: database.db,
  logger,
  policy: config.outbound,
  secretBox: config.secretsKey ? new SecretBox(config.secretsKey) : null,
};

const secretBox = ctx.secretBox;
const ingestion: IngestionContext = {
  db: database.db,
  storage: createObjectStorage(config.storage),
  resolveEmbedder: createEmbedderResolver({
    db: database.db,
    policy: config.outbound,
    decryptSecret: (payload, context) => {
      if (!secretBox) throw new Error('ATLAS_SECRETS_KEY is required to use stored provider keys');
      return secretBox.decrypt(payload, context);
    },
  }),
  chunkingOptions: (documentId) => frameworkChunkingOptions(database.db, documentId),
};

const connection = new Redis(config.redisUrl, {
  maxRetriesPerRequest: null,
  ...redisTlsOptions(config.redisTlsCa),
});
const queue = new Queue(QUEUE, { connection });
const ingestionQueue = new Queue(INGESTION_QUEUE, { connection });
const enqueueIngestion = async (job: { versionId: string; runId: string }) => {
  await ingestionQueue.add('ingest', job, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 30_000 },
    removeOnComplete: 500,
    removeOnFail: 1000,
  });
};

await queue.upsertJobScheduler(
  'mcp-health-check',
  { every: config.mcpHealthIntervalMinutes * 60_000 },
  { name: 'mcp-health-check', opts: { removeOnComplete: 100, removeOnFail: 500 } },
);
await queue.upsertJobScheduler(
  'retention-cleanup',
  { every: config.retentionIntervalMinutes * 60_000 },
  { name: 'retention-cleanup', opts: { removeOnComplete: 100, removeOnFail: 500 } },
);

await queue.upsertJobScheduler(
  'intelligence-sync',
  { every: 30 * 60_000 },
  { name: 'intelligence-sync', opts: { removeOnComplete: 100, removeOnFail: 500 } },
);
const intelligence = {
  db: database.db,
  fetcher: createFeedFetcher(config.outbound),
  fetchLearnPage: createLearnPageFetcher(database.db, config.outbound),
};

await queue.upsertJobScheduler(
  'website-sync',
  { every: 30 * 60_000 },
  { name: 'website-sync', opts: { removeOnComplete: 100, removeOnFail: 500 } },
);

const worker = new Worker(
  QUEUE,
  async (job: Job) => {
    const started = Date.now();
    switch (job.name) {
      case 'mcp-health-check': {
        const result = await runMcpHealthCheck(ctx);
        logger.info(
          { job: job.name, durationMs: Date.now() - started, ...result },
          'Job completed',
        );
        return result;
      }
      case 'retention-cleanup': {
        const result = await runRetentionCleanup(ctx);
        logger.info(
          { job: job.name, durationMs: Date.now() - started, ...result },
          'Job completed',
        );
        return result;
      }
      case 'intelligence-sync': {
        // Sources are synchronised one at a time; a failing source does not block the others.
        const due = await dueIntelligenceSources(database.db);
        const results: Record<string, unknown> = {};
        for (const source of due) {
          try {
            results[source.key] = await syncIntelligenceSource(intelligence, source.id);
          } catch (error) {
            results[source.key] = { error: error instanceof Error ? error.message : String(error) };
          }
        }
        logger.info(
          { job: job.name, durationMs: Date.now() - started, sources: due.length, results },
          'Job completed',
        );
        return results;
      }
      case 'website-sync': {
        const result = await runDueWebsiteSyncs(ctx, ingestion, enqueueIngestion);
        logger.info(
          { job: job.name, durationMs: Date.now() - started, ...result },
          'Job completed',
        );
        return result;
      }
      default:
        throw new Error(`Unknown job ${job.name}`);
    }
  },
  { connection, concurrency: 1 },
);
worker.on('failed', (job, error) =>
  logger.error({ job: job?.name, attempts: job?.attemptsMade, err: error }, 'Job failed'),
);

// Document ingestion (queued by the API on upload, re-index, website sync and framework import).
const ingestionWorker = new Worker(
  INGESTION_QUEUE,
  async (job: Job<{ versionId: string; runId: string }>) => {
    const outcome = await ingestDocumentVersion(ingestion, job.data.versionId, job.data.runId);
    logger.info(
      {
        versionId: job.data.versionId,
        status: outcome.status,
        chunks: outcome.chunks,
        embedded: outcome.embedded,
      },
      'Document ingestion finished',
    );
    // Throwing lets BullMQ retry with backoff; the failure is already recorded in sync_history.
    if (outcome.status === 'failed') throw new Error(outcome.error ?? 'Ingestion failed');
    return outcome;
  },
  { connection, concurrency: 2 },
);
ingestionWorker.on('failed', (job, error) =>
  logger.warn(
    { versionId: job?.data.versionId, attempts: job?.attemptsMade, err: error },
    'Ingestion attempt failed',
  ),
);
logger.info({ queue: QUEUE }, 'Atlas365 worker started');

const shutdown = async () => {
  logger.info('Worker shutting down');
  await worker.close();
  await ingestionWorker.close();
  await queue.close();
  await ingestionQueue.close();
  await connection.quit();
  await database.close();
  process.exit(0);
};
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
