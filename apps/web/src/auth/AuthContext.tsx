import { createContext, useContext } from 'react';
import type { AuthMode } from '@atlas365/shared-types';

export interface AuthContextValue {
  mode: AuthMode;
  canSignOut: boolean;
  signOut: () => void;
}

export const AuthContext = createContext<AuthContextValue>({
  mode: 'development',
  canSignOut: false,
  signOut: () => undefined,
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
