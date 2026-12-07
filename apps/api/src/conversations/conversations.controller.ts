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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  MAX_ATTACHMENT_BYTES,
  attachmentSchema,
  conversationDetailSchema,
  conversationSchema,
  createConversationInput,
  pagedSchema,
  paginationQuery,
  updateConversationInput,
  type Attachment,
  type Conversation,
  type ConversationDetail,
  type Paged,
} from '@atlas365/shared-types';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { ConversationsService } from './conversations.service.js';

@ApiTags('conversations')
@Controller('conversations')
@RequirePermissions('assistant:use', 'conversations:read-own')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @ApiOkResponse({ standardSchema: pagedSchema(conversationSchema) })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: unknown,
  ): Promise<Paged<Conversation>> {
    const { limit, offset } = parseOrThrow(paginationQuery, query);
    return this.conversations.list(user.id, limit, offset);
  }

  @Post()
  @ApiOkResponse({ standardSchema: conversationSchema })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body({ schema: createConversationInput }) body: unknown,
  ): Promise<Conversation> {
    return this.conversations.create(user.id, parseOrThrow(createConversationInput, body ?? {}));
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: conversationDetailSchema })
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.conversations.detail(user.id, assertUuid(id));
  }

  @Patch(':id')
  @ApiOkResponse({ standardSchema: conversationSchema })
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body({ schema: updateConversationInput }) body: unknown,
  ): Promise<Conversation> {
    return this.conversations.update(
      user.id,
      assertUuid(id),
      parseOrThrow(updateConversationInput, body),
    );
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<void> {
    await this.conversations.remove(user.id, assertUuid(id));
  }

  @Post(':id/attachments')
  @ApiConsumes('multipart/form-data')
  @ApiOkResponse({ standardSchema: attachmentSchema })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1, fields: 0 },
    }),
  )
  upload(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<Attachment> {
    return this.conversations.addAttachment(user.id, assertUuid(id), file);
  }
}
