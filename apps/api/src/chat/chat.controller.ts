import { Body, Controller, Param, Post, Req, Res, SetMetadata } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { sendMessageInput } from '@atlas365/shared-types';
import { CurrentUser, RequirePermissions } from '../auth/decorators.js';
import type { AuthenticatedUser } from '../common/request-context.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { ChatService } from './chat.service.js';

/** Marks routes that use the stricter chat rate limit (see AppModule throttler configuration). */
export const CHAT_ROUTE = 'atlas:chatRoute';
const ChatRateLimited = () => SetMetadata(CHAT_ROUTE, true);

/** Aborts when the client disconnects before the response has finished. */
function clientDisconnectSignal(req: Request, res: Response): AbortSignal {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  req.on('aborted', () => controller.abort());
  return controller.signal;
}

@ApiTags('chat')
@Controller('conversations/:id/messages')
@RequirePermissions('assistant:use', 'conversations:read-own')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post()
  @ChatRateLimited()
  @ApiOperation({
    summary: 'Send a message and stream the researched answer',
    description:
      'Returns text/event-stream. Events: run.started, classification, activity, evidence, delta, completed | error (see StreamEvent in @atlas365/shared-types).',
  })
  @ApiProduces('text/event-stream')
  async send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body({ schema: sendMessageInput }) body: unknown,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const input = parseOrThrow(sendMessageInput, body);
    await this.chat.sendMessage(user, assertUuid(id), input, res, clientDisconnectSignal(req, res));
  }

  @Post(':messageId/regenerate')
  @ChatRateLimited()
  @ApiOperation({ summary: 'Regenerate the latest assistant answer (streams like send)' })
  @ApiProduces('text/event-stream')
  async regenerate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    await this.chat.regenerate(
      user,
      assertUuid(id),
      assertUuid(messageId, 'messageId'),
      res,
      clientDisconnectSignal(req, res),
    );
  }
}
