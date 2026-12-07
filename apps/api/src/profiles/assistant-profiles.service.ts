import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, assistantProfiles, eq, type DatabaseHandle } from '@atlas365/database';
import type {
  AssistantProfile,
  CreateAssistantProfileInput,
  UpdateAssistantProfileInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE } from '../common/tokens.js';

type ProfileRow = typeof assistantProfiles.$inferSelect;

/** Operating modes are configurable instruction profiles, not separate AI systems. */
@Injectable()
export class AssistantProfilesService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  toDto(r: ProfileRow): AssistantProfile {
    return {
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      instructions: r.instructions,
      complianceAnalysis: r.complianceAnalysis as AssistantProfile['complianceAnalysis'],
      language: r.language as AssistantProfile['language'],
      maxEvidenceItems: r.maxEvidenceItems,
      fetchFullArticles: r.fetchFullArticles,
      temperature: r.temperature,
      defaultModelId: r.defaultModelId,
      enabled: r.enabled,
      isBuiltIn: r.isBuiltIn,
      sortOrder: r.sortOrder,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  async list(onlyEnabled = false): Promise<AssistantProfile[]> {
    const rows = await this.database.db
      .select()
      .from(assistantProfiles)
      .orderBy(asc(assistantProfiles.sortOrder), asc(assistantProfiles.name));
    return rows.filter((r) => !onlyEnabled || r.enabled).map((r) => this.toDto(r));
  }

  async getByKey(key: string): Promise<ProfileRow | null> {
    const [row] = await this.database.db
      .select()
      .from(assistantProfiles)
      .where(eq(assistantProfiles.key, key))
      .limit(1);
    return row ?? null;
  }

  async requireEnabled(key: string): Promise<ProfileRow> {
    const row = await this.getByKey(key);
    if (!row || !row.enabled)
      throw new BadRequestException(`Assistant profile "${key}" is not available`);
    return row;
  }

  async create(input: CreateAssistantProfileInput): Promise<AssistantProfile> {
    const [row] = await this.database.db
      .insert(assistantProfiles)
      .values({ ...input, isBuiltIn: false })
      .returning()
      .catch((e: unknown) => {
        if (String((e as { cause?: { code?: string } }).cause?.code) === '23505')
          throw new ConflictException('A profile with this key already exists');
        throw e;
      });
    await this.audit.record({
      action: 'assistant_profile.created',
      targetType: 'assistant_profile',
      targetId: row!.id,
      details: { key: row!.key },
    });
    return this.toDto(row!);
  }

  async update(id: string, input: UpdateAssistantProfileInput): Promise<AssistantProfile> {
    const [row] = await this.database.db
      .update(assistantProfiles)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(assistantProfiles.id, id))
      .returning();
    if (!row) throw new NotFoundException('Assistant profile not found');
    await this.audit.record({
      action: 'assistant_profile.updated',
      targetType: 'assistant_profile',
      targetId: id,
      details: { key: row.key, changed: Object.keys(input) },
    });
    return this.toDto(row);
  }

  async remove(id: string): Promise<void> {
    const [row] = await this.database.db
      .select()
      .from(assistantProfiles)
      .where(eq(assistantProfiles.id, id))
      .limit(1);
    if (!row) throw new NotFoundException('Assistant profile not found');
    if (row.isBuiltIn)
      throw new BadRequestException('Built-in profiles cannot be deleted; disable them instead');
    await this.database.db.delete(assistantProfiles).where(eq(assistantProfiles.id, id));
    await this.audit.record({
      action: 'assistant_profile.deleted',
      targetType: 'assistant_profile',
      targetId: id,
      details: { key: row.key },
    });
  }
}
