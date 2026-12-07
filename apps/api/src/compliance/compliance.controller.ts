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
import { z } from 'zod';
import {
  complianceControlSchema,
  complianceFrameworkSchema,
  controlMappingQuery,
  controlMappingSchema,
  controlQuery,
  createControlMappingInput,
  createFrameworkInput,
  frameworkVersionSchema,
  importFrameworkVersionInput,
  importFrameworkVersionResultSchema,
  pagedSchema,
  reviewControlMappingInput,
  updateFrameworkInput,
  updateFrameworkVersionInput,
  type ComplianceControl,
  type ComplianceFramework,
  type ControlMapping,
  type FrameworkVersion,
  type ImportFrameworkVersionResult,
  type Paged,
} from '@atlas365/shared-types';
import { RequirePermissions } from '../auth/decorators.js';
import { assertUuid, parseOrThrow } from '../common/zod.js';
import { ComplianceService } from './compliance.service.js';

@ApiTags('compliance')
@Controller('compliance')
@RequirePermissions('compliance:read')
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get('frameworks')
  @ApiOkResponse({ standardSchema: z.array(complianceFrameworkSchema) })
  frameworks(): Promise<ComplianceFramework[]> {
    return this.compliance.listFrameworks();
  }

  @Get('frameworks/:id')
  @ApiOkResponse({ standardSchema: complianceFrameworkSchema })
  framework(@Param('id') id: string): Promise<ComplianceFramework> {
    return this.compliance.getFramework(assertUuid(id));
  }

  @Post('frameworks')
  @RequirePermissions('compliance:manage')
  @ApiOkResponse({ standardSchema: complianceFrameworkSchema })
  createFramework(
    @Body({ schema: createFrameworkInput }) body: unknown,
  ): Promise<ComplianceFramework> {
    return this.compliance.createFramework(parseOrThrow(createFrameworkInput, body));
  }

  @Patch('frameworks/:id')
  @RequirePermissions('compliance:manage')
  @ApiOkResponse({ standardSchema: complianceFrameworkSchema })
  updateFramework(
    @Param('id') id: string,
    @Body({ schema: updateFrameworkInput }) body: unknown,
  ): Promise<ComplianceFramework> {
    return this.compliance.updateFramework(
      assertUuid(id),
      parseOrThrow(updateFrameworkInput, body),
    );
  }

  @Delete('frameworks/:id')
  @RequirePermissions('compliance:manage')
  @HttpCode(204)
  async deleteFramework(@Param('id') id: string): Promise<void> {
    await this.compliance.deleteFramework(assertUuid(id));
  }

  /**
   * Imports a framework version from an uploaded file (multipart, field `file`) or from an official
   * https URL (`sourceUrl`, non-restricted frameworks only).
   */
  @Post('frameworks/:id/versions')
  @RequirePermissions('compliance:manage')
  @ApiConsumes('multipart/form-data', 'application/json')
  @ApiOkResponse({ standardSchema: importFrameworkVersionResultSchema })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 30 * 1024 * 1024 + 1, files: 1, fields: 20 } }),
  )
  importVersion(
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file: { originalname: string; buffer: Buffer; size: number } | undefined,
  ): Promise<ImportFrameworkVersionResult> {
    return this.compliance.importVersion(
      assertUuid(id),
      parseOrThrow(importFrameworkVersionInput, body ?? {}),
      file,
    );
  }

  @Get('versions')
  @ApiOkResponse({ standardSchema: z.array(frameworkVersionSchema) })
  versions(): Promise<FrameworkVersion[]> {
    return this.compliance.listVersions();
  }

  @Patch('versions/:id')
  @RequirePermissions('compliance:manage')
  @ApiOkResponse({ standardSchema: frameworkVersionSchema })
  updateVersion(
    @Param('id') id: string,
    @Body({ schema: updateFrameworkVersionInput }) body: unknown,
  ): Promise<FrameworkVersion> {
    return this.compliance.updateVersion(
      assertUuid(id),
      parseOrThrow(updateFrameworkVersionInput, body),
    );
  }

  @Delete('versions/:id')
  @RequirePermissions('compliance:manage')
  @HttpCode(204)
  async deleteVersion(@Param('id') id: string): Promise<void> {
    await this.compliance.deleteVersion(assertUuid(id));
  }

  @Get('controls')
  @ApiOkResponse({ standardSchema: pagedSchema(complianceControlSchema) })
  controls(@Query() query: unknown): Promise<Paged<ComplianceControl>> {
    return this.compliance.listControls(parseOrThrow(controlQuery, query));
  }

  @Get('controls/:id')
  @ApiOkResponse({ standardSchema: complianceControlSchema })
  control(@Param('id') id: string): Promise<ComplianceControl> {
    return this.compliance.getControl(assertUuid(id));
  }

  @Get('mappings')
  @ApiOkResponse({ standardSchema: pagedSchema(controlMappingSchema) })
  mappings(@Query() query: unknown): Promise<Paged<ControlMapping>> {
    return this.compliance.listMappings(parseOrThrow(controlMappingQuery, query));
  }

  @Post('mappings')
  @RequirePermissions('compliance:manage')
  @ApiOkResponse({ standardSchema: controlMappingSchema })
  createMapping(
    @Body({ schema: createControlMappingInput }) body: unknown,
  ): Promise<ControlMapping> {
    return this.compliance.createMapping(parseOrThrow(createControlMappingInput, body));
  }

  @Patch('mappings/:id/review')
  @RequirePermissions('compliance:manage')
  @ApiOkResponse({ standardSchema: controlMappingSchema })
  review(
    @Param('id') id: string,
    @Body({ schema: reviewControlMappingInput }) body: unknown,
  ): Promise<ControlMapping> {
    return this.compliance.reviewMapping(
      assertUuid(id),
      parseOrThrow(reviewControlMappingInput, body).status,
    );
  }

  @Delete('mappings/:id')
  @RequirePermissions('compliance:manage')
  @HttpCode(204)
  async deleteMapping(@Param('id') id: string): Promise<void> {
    await this.compliance.deleteMapping(assertUuid(id));
  }
}
