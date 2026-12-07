import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import {
  MAX_DOCUMENT_BYTES,
  createKnowledgeDomainInput,
  createKnowledgeSourceInput,
  documentChunkSchema,
  documentDetailSchema,
  documentQuery,
  ingestionRunQuery,
  ingestionRunSchema,
  knowledgeDocumentSchema,
  knowledgeDomainSchema,
  knowledgeSearchInput,
  knowledgeSearchResultSchema,
  knowledgeSourceSchema,
  pagedSchema,
  paginationQuery,
  syncResultSchema,
  updateKnowledgeDomainInput,
  updateKnowledgeSourceInput,
  uploadDocumentFields,
  uploadDocumentResultSchema,
  type DocumentChunk,
  type DocumentDetail,
  type IngestionRun,
  type KnowledgeDocument,
  type KnowledgeDomain,
  type KnowledgeSearchResult,
  type KnowledgeSource,
  type Paged,
  type SyncResult,
  type UploadDocumentResult,
} from '@atlas365/shared-types';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { knowledgeAccess } from './access.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { DocumentsService } from './documents.service.js';
import { KnowledgeSourcesService } from './knowledge-sources.service.js';

@ApiTags('knowledge')
@Controller('knowledge')
@RequirePermissions('knowledge:read')
export class KnowledgeController {
  constructor(
    private readonly sources: KnowledgeSourcesService,
    private readonly docs: DocumentsService,
  ) {}

  // --- Sources -----------------------------------------------------------------------------

  @Get('sources')
  @ApiOkResponse({ standardSchema: z.array(knowledgeSourceSchema) })
  listSources(@CurrentUser() user: AuthenticatedUser): Promise<KnowledgeSource[]> {
    return this.sources.list(knowledgeAccess(user));
  }

  @Post('sources')
  @RequirePermissions('knowledge:manage')
  @ApiOkResponse({ standardSchema: knowledgeSourceSchema })
  createSource(
    @Body({ schema: createKnowledgeSourceInput }) body: unknown,
  ): Promise<KnowledgeSource> {
    return this.sources.create(parseOrThrow(createKnowledgeSourceInput, body));
  }

  @Patch('sources/:id')
  @RequirePermissions('knowledge:manage')
  @ApiOkResponse({ standardSchema: knowledgeSourceSchema })
  updateSource(
    @Param('id') id: string,
    @Body({ schema: updateKnowledgeSourceInput }) body: unknown,
  ): Promise<KnowledgeSource> {
    return this.sources.update(assertUuid(id), parseOrThrow(updateKnowledgeSourceInput, body));
  }

  @Delete('sources/:id')
  @RequirePermissions('knowledge:manage')
  @HttpCode(204)
  async deleteSource(@Param('id') id: string): Promise<void> {
    await this.sources.remove(assertUuid(id));
  }

  /** Fetches the approved URLs of a website source now (robots.txt respected). */
  @Post('sources/:id/sync')
  @RequirePermissions('knowledge:manage')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: syncResultSchema })
  sync(@Param('id') id: string): Promise<SyncResult> {
    return this.sources.sync(assertUuid(id));
  }

  // --- Documents ---------------------------------------------------------------------------

  @Get('documents')
  @ApiOkResponse({ standardSchema: pagedSchema(knowledgeDocumentSchema) })
  listDocuments(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ): Promise<Paged<KnowledgeDocument>> {
    return this.docs.list(parseOrThrow(documentQuery, query), knowledgeAccess(user));
  }

  @Post('documents')
  @RequirePermissions('knowledge:manage')
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ standardSchema: uploadDocumentResultSchema })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES + 1, files: 1, fields: 10 } }),
  )
  upload(
    @Body() body: unknown,
    @UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<UploadDocumentResult> {
    return this.docs.upload(parseOrThrow(uploadDocumentFields, body ?? {}), file);
  }

  @Get('documents/:id')
  @ApiOkResponse({ standardSchema: documentDetailSchema })
  detail(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<DocumentDetail> {
    return this.docs.detail(assertUuid(id), knowledgeAccess(user));
  }

  @Get('documents/:id/chunks')
  @ApiOkResponse({ standardSchema: pagedSchema(documentChunkSchema) })
  chunks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query() query: unknown,
  ): Promise<Paged<DocumentChunk>> {
    const { limit, offset } = parseOrThrow(paginationQuery, query);
    return this.docs.chunks(assertUuid(id), limit, offset, knowledgeAccess(user));
  }

  /** Downloads the original file of a version (always as an attachment). */
  @Get('documents/:id/versions/:versionId/original')
  async original(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('versionId') versionId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { data, fileName, mediaType } = await this.docs.original(
      assertUuid(id),
      assertUuid(versionId, 'versionId'),
      knowledgeAccess(user),
    );
    res.setHeader('Content-Type', mediaType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.end(Buffer.from(data));
  }

  @Post('documents/:id/reindex')
  @RequirePermissions('knowledge:manage')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: ingestionRunSchema })
  reindex(@Param('id') id: string): Promise<IngestionRun> {
    return this.docs.reindex(assertUuid(id));
  }

  @Delete('documents/:id')
  @RequirePermissions('knowledge:manage')
  @HttpCode(204)
  async deleteDocument(@Param('id') id: string): Promise<void> {
    await this.docs.remove(assertUuid(id));
  }

  // --- Ingestion history and search ----------------------------------------------------------

  @Get('ingestion-runs')
  @ApiOkResponse({ standardSchema: pagedSchema(ingestionRunSchema) })
  runs(@Query() query: unknown): Promise<Paged<IngestionRun>> {
    return this.docs.runs(parseOrThrow(ingestionRunQuery, query));
  }

  @Post('search')
  @HttpCode(200)
  @ApiOkResponse({ standardSchema: knowledgeSearchResultSchema })
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: knowledgeSearchInput }) body: unknown,
  ): Promise<KnowledgeSearchResult> {
    return this.docs.search(parseOrThrow(knowledgeSearchInput, body), knowledgeAccess(user));
  }

  // --- Knowledge domains -----------------------------------------------------------------------

  @Get('domains')
  @ApiOkResponse({ standardSchema: z.array(knowledgeDomainSchema) })
  domains(): Promise<KnowledgeDomain[]> {
    return this.sources.listDomains();
  }

  @Post('domains')
  @RequirePermissions('knowledge:manage')
  @ApiOkResponse({ standardSchema: knowledgeDomainSchema })
  createDomain(
    @Body({ schema: createKnowledgeDomainInput }) body: unknown,
  ): Promise<KnowledgeDomain> {
    return this.sources.createDomain(parseOrThrow(createKnowledgeDomainInput, body));
  }

  @Patch('domains/:id')
  @RequirePermissions('knowledge:manage')
  @ApiOkResponse({ standardSchema: knowledgeDomainSchema })
  updateDomain(
    @Param('id') id: string,
    @Body({ schema: updateKnowledgeDomainInput }) body: unknown,
  ): Promise<KnowledgeDomain> {
    return this.sources.updateDomain(
      assertUuid(id),
      parseOrThrow(updateKnowledgeDomainInput, body),
    );
  }
}
