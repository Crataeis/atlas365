import type { AuthenticatedUser } from '../common/request-context.js';

/**
 * Knowledge content access for a user: `undefined` means unrestricted (knowledge administrators and
 * administrators), otherwise the user's roles, matched against each source's allowed roles.
 */
export type KnowledgeAccess = readonly string[] | undefined;

export function knowledgeAccess(user: AuthenticatedUser): KnowledgeAccess {
  return user.permissions.has('knowledge:manage') ? undefined : user.roles;
}

export function canReadSource(access: KnowledgeAccess, allowedRoles: readonly string[]): boolean {
  return (
    access === undefined ||
    allowedRoles.length === 0 ||
    allowedRoles.some((r) => access.includes(r))
  );
}
