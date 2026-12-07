import { createContext, useContext } from 'react';
import type { CurrentUser, Permission } from '@atlas365/shared-types';
import { hasPermission } from '../../lib/permissions';

export const CurrentUserContext = createContext<CurrentUser | null>(null);

export function useCurrentUserContext(): CurrentUser | null {
  return useContext(CurrentUserContext);
}

export function usePermission(permission: Permission): boolean {
  return hasPermission(useContext(CurrentUserContext)?.permissions, permission);
}

export function usePermissions(): readonly string[] {
  return useContext(CurrentUserContext)?.permissions ?? [];
}
