import { Inject, Injectable } from '@nestjs/common';
import {
  APPLICATION_SETTINGS_KEY,
  DEFAULT_APPLICATION_SETTINGS,
  applicationSettings,
  eq,
  type DatabaseHandle,
} from '@atlas365/database';
import {
  applicationSettingsSchema,
  type ApplicationSettings,
  type UpdateApplicationSettingsInput,
} from '@atlas365/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { RequestContext } from '../common/request-context.js';
import { DATABASE } from '../common/tokens.js';

@Injectable()
export class AppSettingsService {
  private cached: { value: ApplicationSettings; at: number } | null = null;

  constructor(
    @Inject(DATABASE) private readonly database: DatabaseHandle,
    private readonly audit: AuditService,
  ) {}

  async get(): Promise<ApplicationSettings> {
    if (this.cached && Date.now() - this.cached.at < 30_000) return this.cached.value;
    const [row] = await this.database.db
      .select()
      .from(applicationSettings)
      .where(eq(applicationSettings.key, APPLICATION_SETTINGS_KEY))
      .limit(1);
    const merged = {
      ...DEFAULT_APPLICATION_SETTINGS,
      ...((row?.value as object | undefined) ?? {}),
    };
    const parsed = applicationSettingsSchema.safeParse(merged);
    const value = parsed.success
      ? parsed.data
      : applicationSettingsSchema.parse(DEFAULT_APPLICATION_SETTINGS);
    this.cached = { value, at: Date.now() };
    return value;
  }

  async update(patch: UpdateApplicationSettingsInput): Promise<ApplicationSettings> {
    const current = await this.get();
    const next = applicationSettingsSchema.parse({ ...current, ...patch });
    await this.database.db
      .insert(applicationSettings)
      .values({
        key: APPLICATION_SETTINGS_KEY,
        value: next,
        updatedBy: RequestContext.get()?.user?.id ?? null,
      })
      .onConflictDoUpdate({
        target: applicationSettings.key,
        set: {
          value: next,
          updatedAt: new Date(),
          updatedBy: RequestContext.get()?.user?.id ?? null,
        },
      });
    this.cached = null;
    await this.audit.record({
      action: 'settings.updated',
      targetType: 'application_settings',
      details: { changed: Object.keys(patch) },
    });
    return next;
  }
}
