import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  connectionTestResultSchema,
  createMcpServerInput,
  mcpServerSchema,
  mcpToolSchema,
  updateMcpServerInput,
  updateMcpToolInput,
  type ConnectionTestResult,
  type McpServer,
  type McpTool,
} from '@atlas365/shared-types';
import { RequirePermissions } from '../auth/decorators.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { McpServersService } from './mcp-servers.service.js';

@ApiTags('admin: mcp servers')
@Controller('admin/mcp-servers')
@RequirePermissions('mcp-servers:manage')
export class McpServersController {
  constructor(private readonly servers: McpServersService) {}

  @Get()
  @ApiOkResponse({ standardSchema: z.array(mcpServerSchema) })
  list(): Promise<McpServer[]> {
    return this.servers.list();
  }

  @Get(':id')
  @ApiOkResponse({ standardSchema: mcpServerSchema })
  get(@Param('id') id: string): Promise<McpServer> {
    return this.servers.get(assertUuid(id));
  }

  @Post()
  @ApiOkResponse({ standardSchema: mcpServerSchema })
  create(@Body({ schema: createMcpServerInput }) body: unknown): Promise<McpServer> {
    return this.servers.create(parseOrThrow(createMcpServerInput, body));
  }

  @Patch(':id')
  @ApiOkResponse({ standardSchema: mcpServerSchema })
  update(
    @Param('id') id: string,
    @Body({ schema: updateMcpServerInput }) body: unknown,
  ): Promise<McpServer> {
    return this.servers.update(assertUuid(id), parseOrThrow(updateMcpServerInput, body));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.servers.remove(assertUuid(id));
  }

  /** Connects to the server (backend-initiated), discovers tools and updates connection status. */
  @Post(':id/test')
  @HttpCode(200)
  @ApiOkResponse({
    standardSchema: z.object({ result: connectionTestResultSchema, server: mcpServerSchema }),
  })
  test(@Param('id') id: string): Promise<{ result: ConnectionTestResult; server: McpServer }> {
    return this.servers.discover(assertUuid(id));
  }

  @Patch(':id/tools/:toolId')
  @ApiOkResponse({ standardSchema: mcpToolSchema })
  setTool(
    @Param('id') id: string,
    @Param('toolId') toolId: string,
    @Body({ schema: updateMcpToolInput }) body: unknown,
  ): Promise<McpTool> {
    const { allowed } = parseOrThrow(updateMcpToolInput, body);
    return this.servers.setToolAllowed(assertUuid(id), assertUuid(toolId, 'toolId'), allowed);
  }
}
