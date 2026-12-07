import { z } from 'zod';

/**
 * Application roles. In production these are Microsoft Entra ID app roles
 * (the `roles` claim of the access token). The values are the app role `value`s.
 */
export const APP_ROLES = [
  'Administrator',
  'KnowledgeAdministrator',
  'ComplianceAdministrator',
  'Engineer',
  'SecuritySpecialist',
  'Reader',
] as const;
export const appRoleSchema = z.enum(APP_ROLES);
export type AppRole = z.infer<typeof appRoleSchema>;

/** Fine-grained permissions. Endpoints are guarded by permissions, never by role names. */
export const PERMISSIONS = [
  'assistant:use',
  'conversations:read-own',
  'settings:read',
  'settings:manage',
  'ai-providers:manage',
  'mcp-servers:manage',
  'profiles:manage',
  'audit:read',
  'research-runs:read-all',
  'knowledge:read',
  'knowledge:manage',
  'compliance:read',
  'compliance:manage',
  'intelligence:read',
  'intelligence:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<AppRole, readonly Permission[]> = {
  Administrator: PERMISSIONS,
  KnowledgeAdministrator: [
    'assistant:use',
    'conversations:read-own',
    'settings:read',
    'knowledge:read',
    'knowledge:manage',
    'compliance:read',
    'intelligence:read',
    'intelligence:manage',
  ],
  ComplianceAdministrator: [
    'assistant:use',
    'conversations:read-own',
    'settings:read',
    'knowledge:read',
    'compliance:read',
    'compliance:manage',
    'intelligence:read',
  ],
  Engineer: [
    'assistant:use',
    'conversations:read-own',
    'knowledge:read',
    'compliance:read',
    'intelligence:read',
  ],
  SecuritySpecialist: [
    'assistant:use',
    'conversations:read-own',
    'knowledge:read',
    'compliance:read',
    'intelligence:read',
  ],
  Reader: [
    'assistant:use',
    'conversations:read-own',
    'knowledge:read',
    'compliance:read',
    'intelligence:read',
  ],
};

export function permissionsForRoles(roles: readonly AppRole[]): Permission[] {
  const set = new Set<Permission>();
  for (const role of roles) for (const p of ROLE_PERMISSIONS[role] ?? []) set.add(p);
  return [...set].sort();
}

export const authModeSchema = z.enum(['entra', 'development']);
export type AuthMode = z.infer<typeof authModeSchema>;

export const currentUserSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string().nullable(),
  roles: z.array(appRoleSchema),
  permissions: z.array(z.string()),
  authMode: authModeSchema,
});
export type CurrentUser = z.infer<typeof currentUserSchema>;

/** Public configuration the web client needs before sign-in (no secrets). */
export const authConfigSchema = z.object({
  mode: authModeSchema,
  tenantId: z.string().nullable(),
  spaClientId: z.string().nullable(),
  apiScope: z.string().nullable(),
});
export type AuthConfig = z.infer<typeof authConfigSchema>;
