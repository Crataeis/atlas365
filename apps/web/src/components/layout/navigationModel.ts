import type { Permission } from '@atlas365/shared-types';
import { hasPermission } from '../../lib/permissions';

export type NavIconKey =
  | 'overview'
  | 'new-conversation'
  | 'history'
  | 'documents'
  | 'knowledge-sources'
  | 'knowledge-domains'
  | 'ingestion'
  | 'frameworks'
  | 'controls'
  | 'framework-versions'
  | 'mappings'
  | 'intelligence-overview'
  | 'intelligence-updates'
  | 'intelligence-advisories'
  | 'intelligence-deprecations'
  | 'intelligence-framework-updates'
  | 'intelligence-sources'
  | 'ai-providers'
  | 'mcp-servers'
  | 'profiles'
  | 'settings'
  | 'audit';

export interface NavEntry {
  value: string;
  label: string;
  path: string;
  icon: NavIconKey;
  permission?: Permission;
}

export interface NavGroup {
  id: string;
  label: string | null;
  items: NavEntry[];
}

const GROUPS: NavGroup[] = [
  {
    id: 'home',
    label: null,
    items: [{ value: 'overview', label: 'Overview', path: '/', icon: 'overview' }],
  },
  {
    id: 'assistant',
    label: 'AI Assistant',
    items: [
      {
        value: 'assistant',
        label: 'New conversation',
        path: '/assistant',
        icon: 'new-conversation',
      },
      {
        value: 'history',
        label: 'Conversation history',
        path: '/assistant/history',
        icon: 'history',
      },
    ],
  },
  {
    id: 'knowledge',
    label: 'Knowledge Center',
    items: [
      {
        value: 'documents',
        label: 'Documents',
        path: '/knowledge/documents',
        icon: 'documents',
        permission: 'knowledge:read',
      },
      {
        value: 'knowledge-sources',
        label: 'Knowledge sources',
        path: '/knowledge/sources',
        icon: 'knowledge-sources',
        permission: 'knowledge:read',
      },
      {
        value: 'knowledge-domains',
        label: 'Knowledge domains',
        path: '/knowledge/domains',
        icon: 'knowledge-domains',
        permission: 'knowledge:read',
      },
      {
        value: 'ingestion',
        label: 'Ingestion history',
        path: '/knowledge/ingestion-history',
        icon: 'ingestion',
        permission: 'knowledge:read',
      },
    ],
  },
  {
    id: 'compliance',
    label: 'Compliance Center',
    items: [
      {
        value: 'frameworks',
        label: 'Frameworks',
        path: '/compliance/frameworks',
        icon: 'frameworks',
        permission: 'compliance:read',
      },
      {
        value: 'controls',
        label: 'Controls',
        path: '/compliance/controls',
        icon: 'controls',
        permission: 'compliance:read',
      },
      {
        value: 'framework-versions',
        label: 'Framework versions',
        path: '/compliance/versions',
        icon: 'framework-versions',
        permission: 'compliance:read',
      },
      {
        value: 'mappings',
        label: 'Control mappings',
        path: '/compliance/mappings',
        icon: 'mappings',
        permission: 'compliance:read',
      },
    ],
  },
  {
    id: 'intelligence',
    label: 'Intelligence Center',
    items: [
      {
        value: 'intelligence-overview',
        label: 'Overview',
        path: '/intelligence',
        icon: 'intelligence-overview',
        permission: 'intelligence:read',
      },
      {
        value: 'intelligence-updates',
        label: 'Microsoft updates',
        path: '/intelligence/updates',
        icon: 'intelligence-updates',
        permission: 'intelligence:read',
      },
      {
        value: 'intelligence-advisories',
        label: 'Security advisories',
        path: '/intelligence/security-advisories',
        icon: 'intelligence-advisories',
        permission: 'intelligence:read',
      },
      {
        value: 'intelligence-deprecations',
        label: 'Deprecations',
        path: '/intelligence/deprecations',
        icon: 'intelligence-deprecations',
        permission: 'intelligence:read',
      },
      {
        value: 'intelligence-framework-updates',
        label: 'Framework updates',
        path: '/intelligence/framework-updates',
        icon: 'intelligence-framework-updates',
        permission: 'intelligence:read',
      },
      {
        value: 'intelligence-sources',
        label: 'Sources',
        path: '/intelligence/sources',
        icon: 'intelligence-sources',
        permission: 'intelligence:read',
      },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      {
        value: 'ai-providers',
        label: 'AI providers',
        path: '/settings/ai-providers',
        icon: 'ai-providers',
        permission: 'ai-providers:manage',
      },
      {
        value: 'mcp-servers',
        label: 'MCP servers',
        path: '/settings/mcp-servers',
        icon: 'mcp-servers',
        permission: 'mcp-servers:manage',
      },
      {
        value: 'profiles',
        label: 'Assistant profiles',
        path: '/settings/assistant-profiles',
        icon: 'profiles',
        permission: 'profiles:manage',
      },
      {
        value: 'application',
        label: 'Application settings',
        path: '/settings/application',
        icon: 'settings',
        permission: 'settings:manage',
      },
      {
        value: 'audit',
        label: 'Audit logs',
        path: '/settings/audit-logs',
        icon: 'audit',
        permission: 'audit:read',
      },
    ],
  },
];

/** Navigation groups visible for the given permissions (empty groups are removed). */
export function buildNavigation(permissions: readonly string[]): NavGroup[] {
  return GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => !item.permission || hasPermission(permissions, item.permission),
    ),
  })).filter((group) => group.items.length > 0);
}

export function settingsEntries(permissions: readonly string[]): NavEntry[] {
  return buildNavigation(permissions).find((g) => g.id === 'settings')?.items ?? [];
}

/** Nav item value selected for a pathname. */
export function selectedNavValue(pathname: string): string {
  if (pathname === '/') return 'overview';
  if (pathname.startsWith('/assistant/history')) return 'history';
  if (pathname.startsWith('/assistant')) return 'assistant';
  // The most specific item whose path is the pathname or one of its parent paths.
  const entry = GROUPS.flatMap((g) => g.items)
    .filter((i) => i.path !== '/' && (pathname === i.path || pathname.startsWith(`${i.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return entry?.value ?? '';
}
