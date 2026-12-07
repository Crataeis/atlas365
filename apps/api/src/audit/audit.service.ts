import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import { auditLogs, count, desc, eq, type DatabaseHandle } from '@atlas365/database';
import { redactObject } from '@atlas365/security';
import type { AuditLog, AuditLogQuery, Paged } from '@atlas365/shared-types';
import { RequestContext, type AuthenticatedUser } from '../common/request-context.js';
import { DATABASE, LOGGER } from '../common/tokens.js';

export interface AuditEntry {
  action: string;
  targetType?: string;
  targetId?: string;
  outcome?: 'success' | 'failure' | 'denied';
  details?: Record<string, unknown>;
  actor?: Pick<AuthenticatedUser, 'id' | 'displayName'> | null;
}

/**
 * Append-only audit trail for security-relevant actions (configuration changes, authorisation
 * failures, conversation deletion). Details are passed through secret redaction and must never
 * contain conversation content.
 */
@Injectable()
export class AuditService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async record(entry: AuditEntry): Promise<void> {
    const ctx = RequestContext.get();
    const actor = entry.actor === undefined ? ctx?.user : entry.actor;
    try {
      await this.database.db.insert(auditLogs).values({
        actorId: actor?.id ?? null,
        actorName: actor?.displayName ?? null,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        outcome: entry.outcome ?? 'success',
        details: redactObject(entry.details ?? {}),
        ipAddress: ctx?.ip ?? null,
        correlationId: ctx?.correlationId ?? null,
      });
    } catch (error) {
      // Audit failures must be visible to operators but must not break the user action.
      this.logger.error({ err: error, action: entry.action }, 'Failed to write audit log');
    }
  }

  async list(query: AuditLogQuery): Promise<Paged<AuditLog>> {
    const where = query.action ? eq(auditLogs.action, query.action) : undefined;
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select()
        .from(auditLogs)
        .where(where)
        .orderBy(desc(auditLogs.createdAt))
        .limit(query.limit)
        .offset(query.offset),
      this.database.db.select({ value: count() }).from(auditLogs).where(where),
    ]);
    return {
      total: total?.value ?? 0,
      items: rows.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        actorName: r.actorName,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        outcome: r.outcome as AuditLog['outcome'],
        details: (r.details ?? {}) as Record<string, unknown>,
        correlationId: r.correlationId,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }
}
