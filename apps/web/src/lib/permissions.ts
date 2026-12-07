import type { Permission } from '@atlas365/shared-types';

export const ADMIN_PERMISSIONS = [
  'ai-providers:manage',
  'mcp-servers:manage',
  'profiles:manage',
  'settings:manage',
  'audit:read',
] as const satisfies readonly Permission[];

export function hasPermission(
  permissions: readonly string[] | undefined,
  permission: Permission,
): boolean {
  return !!permissions?.includes(permission);
}

export function hasAnyAdminPermission(permissions: readonly string[] | undefined): boolean {
  return ADMIN_PERMISSIONS.some((p) => hasPermission(permissions, p));
}
