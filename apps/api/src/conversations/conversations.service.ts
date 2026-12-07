import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { extname } from 'node:path';
import {
  and,
  asc,
  conversations,
  count,
  desc,
  eq,
  inArray,
  isNull,
  messageAttachments,
  messageCitations,
  messages,
  researchRuns,
  type DatabaseHandle,
} from '@atlas365/database';
import { sha256Hex } from '@atlas365/security';
import {
  ATTACHMENT_EXTENSIONS,
  MAX_ATTACHMENT_BYTES,
  verificationSummarySchema,
  type Attachment,
  type Citation,
  type Conversation,
  type ConversationDetail,
  type CreateConversationInput,
  type Message,
  type Paged,
  type UpdateConversationInput,
} from '@atlas365/shared-types';
import { AiModelsService } from '../ai/ai-models.service.js';
import { AuditService } from '../audit/audit.service.js';
import { DATABASE } from '../common/tokens.js';
import { toIso } from '../common/zod.js';
import { AssistantProfilesService } from '../profiles/assistant-profiles.service.js';
import { AppSettingsService } from '../settings/app-settings.service.js';

type ConversationRow = typeof conversations.$inferSelect;
type MessageRow = typeof messages.$inferSelect;
type CitationRow = typeof messageCitations.$inferSelect;
type AttachmentRow = typeof messageAttachments.$inferSelect;

export const DEFAULT_TITLE = 'New conversation';

const MEDIA_TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.xml': 'application/xml',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.csv': 'text/csv',
};

/**
 * Conversation persistence. Every query is scoped to the owning user (data isolation);
 * a conversation owned by someone else is reported as not found.
 */
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly profiles: AssistantProfilesService,
    private readonly settings: AppSettingsService,
    private readonly audit: AuditService,
    private readonly models: AiModelsService,
  ) {}

  private async assertModel(modelId: string | null | undefined): Promise<void> {
    if (!modelId) return;
    try {
      await this.models.resolve(modelId);
    } catch {
      throw new BadRequestException('Unknown model');
    }
  }

  toDto(c: ConversationRow): Conversation {
    return {
      id: c.id,
      title: c.title,
      profileKey: c.profileKey,
      modelId: c.modelId,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  }

  async list(ownerId: string, limit: number, offset: number): Promise<Paged<Conversation>> {
    const where = eq(conversations.ownerId, ownerId);
    const [rows, [total]] = await Promise.all([
      this.database.db
        .select()
        .from(conversations)
        .where(where)
        .orderBy(desc(conversations.updatedAt))
        .limit(limit)
        .offset(offset),
      this.database.db.select({ value: count() }).from(conversations).where(where),
    ]);
    return { items: rows.map((r) => this.toDto(r)), total: total?.value ?? 0 };
  }

  async getOwned(ownerId: string, id: string): Promise<ConversationRow> {
    const [row] = await this.database.db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.ownerId, ownerId)))
      .limit(1);
    if (!row) throw new NotFoundException('Conversation not found');
    return row;
  }

  async create(ownerId: string, input: CreateConversationInput): Promise<Conversation> {
    const profileKey = input.profileKey ?? (await this.settings.get()).defaultProfileKey;
    await this.profiles.requireEnabled(profileKey);
    await this.assertModel(input.modelId);
    const [row] = await this.database.db
      .insert(conversations)
      .values({
        ownerId,
        title: input.title ?? DEFAULT_TITLE,
        profileKey,
        modelId: input.modelId ?? null,
      })
      .returning();
    return this.toDto(row!);
  }

  async update(ownerId: string, id: string, input: UpdateConversationInput): Promise<Conversation> {
    await this.getOwned(ownerId, id);
    if (input.profileKey) await this.profiles.requireEnabled(input.profileKey);
    await this.assertModel(input.modelId);
    const [row] = await this.database.db
      .update(conversations)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(conversations.id, id), eq(conversations.ownerId, ownerId)))
      .returning();
    return this.toDto(row!);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    await this.getOwned(ownerId, id);
    await this.database.db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.ownerId, ownerId)));
    // The title is not logged: it may contain sensitive content.
    await this.audit.record({
      action: 'conversation.deleted',
      targetType: 'conversation',
      targetId: id,
    });
  }

  async detail(ownerId: string, id: string): Promise<ConversationDetail> {
    const conversation = await this.getOwned(ownerId, id);
    const rows = await this.database.db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, id), isNull(messages.supersededAt)))
      .orderBy(asc(messages.seq));
    return { ...this.toDto(conversation), messages: await this.messageDtos(rows) };
  }

  /** Assembles message DTOs with citations, attachments and research run ids (batched queries). */
  async messageDtos(rows: MessageRow[]): Promise<Message[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [citationRows, attachmentRows, runRows] = await Promise.all([
      this.database.db
        .select()
        .from(messageCitations)
        .where(inArray(messageCitations.messageId, ids))
        .orderBy(asc(messageCitations.index)),
      this.database.db
        .select()
        .from(messageAttachments)
        .where(inArray(messageAttachments.messageId, ids)),
      this.database.db
        .select({ id: researchRuns.id, messageId: researchRuns.assistantMessageId })
        .from(researchRuns)
        .where(inArray(researchRuns.assistantMessageId, ids)),
    ]);
    return rows.map((m) => this.messageDto(m, citationRows, attachmentRows, runRows));
  }

  messageDto(
    m: MessageRow,
    citationRows: CitationRow[],
    attachmentRows: AttachmentRow[],
    runRows: { id: string; messageId: string | null }[],
  ): Message {
    const verification = m.verification
      ? verificationSummarySchema.safeParse(m.verification)
      : null;
    return {
      id: m.id,
      conversationId: m.conversationId,
      role: m.role as Message['role'],
      content: m.content,
      status: m.status as Message['status'],
      errorMessage: m.errorMessage,
      profileKey: m.profileKey,
      modelId: m.modelId,
      researchRunId: runRows.find((r) => r.messageId === m.id)?.id ?? null,
      citations: citationRows.filter((c) => c.messageId === m.id).map((c) => this.citationDto(c)),
      verification: verification?.success ? verification.data : null,
      attachments: attachmentRows
        .filter((a) => a.messageId === m.id)
        .map((a) => this.attachmentDto(a)),
      createdAt: m.createdAt.toISOString(),
    };
  }

  citationDto(c: CitationRow): Citation {
    return {
      index: c.index,
      sourceKind: c.sourceKind as Citation['sourceKind'],
      evidenceKind: c.evidenceKind as Citation['evidenceKind'],
      title: c.title,
      publisher: c.publisher,
      url: c.url,
      section: c.section,
      pageNumber: c.pageNumber,
      controlId: c.controlId,
      frameworkVersion: c.frameworkVersion,
      publishedAt: toIso(c.publishedAt),
      modifiedAt: toIso(c.modifiedAt),
      retrievedAt: c.retrievedAt.toISOString(),
      excerpt: c.excerpt,
      toolName: c.toolName,
      serverName: c.serverName,
      flags: c.flags as Citation['flags'],
      cited: c.cited,
    };
  }

  attachmentDto(a: AttachmentRow): Attachment {
    return {
      id: a.id,
      fileName: a.fileName,
      mediaType: a.mediaType,
      sizeBytes: a.sizeBytes,
      sha256: a.sha256,
      createdAt: a.createdAt.toISOString(),
    };
  }

  /**
   * Stores a text attachment. Only allow-listed text formats; content must be valid UTF-8 without
   * NUL bytes (binary content is rejected). Attachments are treated as untrusted, sensitive data.
   */
  async addAttachment(
    ownerId: string,
    conversationId: string,
    file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<Attachment> {
    await this.getOwned(ownerId, conversationId);
    if (!file) throw new BadRequestException('A file is required (form field "file")');
    if (file.size > MAX_ATTACHMENT_BYTES)
      throw new PayloadTooLargeException(
        `Attachments are limited to ${MAX_ATTACHMENT_BYTES} bytes`,
      );
    const fileName = file.originalname.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200);
    const ext = extname(fileName).toLowerCase();
    if (!(ATTACHMENT_EXTENSIONS as readonly string[]).includes(ext)) {
      throw new BadRequestException(
        `Unsupported file type. Allowed: ${ATTACHMENT_EXTENSIONS.join(', ')}`,
      );
    }
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true })
        .decode(file.buffer)
        .replace(/^\uFEFF/, '');
    } catch {
      throw new BadRequestException('The file is not valid UTF-8 text');
    }
    if (content.includes('\u0000')) throw new BadRequestException('Binary content is not allowed');
    if (ext === '.json') {
      try {
        JSON.parse(content);
      } catch {
        throw new BadRequestException('The JSON file is not valid JSON');
      }
    }
    const [row] = await this.database.db
      .insert(messageAttachments)
      .values({
        ownerId,
        conversationId,
        fileName,
        mediaType: MEDIA_TYPES[ext] ?? 'text/plain',
        sizeBytes: file.size,
        sha256: sha256Hex(file.buffer),
        content,
      })
      .returning();
    return this.attachmentDto(row!);
  }
}
