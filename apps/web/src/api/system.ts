import type { AuthConfig, CurrentUser, Overview } from '@atlas365/shared-types';
import { apiJson } from './http';

export const systemApi = {
  authConfig: () => apiJson<AuthConfig>('/auth/config', { authenticated: false }),
  me: () => apiJson<CurrentUser>('/me'),
  overview: () => apiJson<Overview>('/overview'),
};
