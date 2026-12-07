import type { ComponentType } from 'react';
import { Navigate, type RouteObject } from 'react-router';
import type { Permission } from '@atlas365/shared-types';
import { AppShell } from './components/layout/AppShell';
import { RequirePermission } from './components/layout/RequirePermission';
import { AssistantPage } from './pages/AssistantPage';
import { ConversationHistoryPage } from './pages/ConversationHistoryPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsIndexPage } from './pages/settings/SettingsIndexPage';

/** A code-split page guarded by a permission. */
function guarded(
  path: string,
  permission: Permission,
  load: () => Promise<ComponentType>,
): RouteObject {
  return {
    path,
    lazy: async () => {
      const Component = await load();
      return {
        element: (
          <RequirePermission permission={permission}>
            <Component />
          </RequirePermission>
        ),
      };
    },
  };
}

/** Settings, knowledge and compliance pages are code-split: most users rarely open them. */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: <OverviewPage /> },
      { path: 'assistant/history', element: <ConversationHistoryPage /> },
      { path: 'assistant/:conversationId?', element: <AssistantPage /> },
      { path: 'knowledge', element: <Navigate to="/knowledge/documents" replace /> },
      guarded(
        'knowledge/documents',
        'knowledge:read',
        async () => (await import('./pages/knowledge/DocumentsPage')).DocumentsPage,
      ),
      guarded(
        'knowledge/documents/:id',
        'knowledge:read',
        async () => (await import('./pages/knowledge/DocumentDetailPage')).DocumentDetailPage,
      ),
      guarded(
        'knowledge/sources',
        'knowledge:read',
        async () => (await import('./pages/knowledge/KnowledgeSourcesPage')).KnowledgeSourcesPage,
      ),
      guarded(
        'knowledge/domains',
        'knowledge:read',
        async () => (await import('./pages/knowledge/KnowledgeDomainsPage')).KnowledgeDomainsPage,
      ),
      guarded(
        'knowledge/ingestion-history',
        'knowledge:read',
        async () => (await import('./pages/knowledge/IngestionHistoryPage')).IngestionHistoryPage,
      ),
      { path: 'compliance', element: <Navigate to="/compliance/frameworks" replace /> },
      guarded(
        'compliance/frameworks',
        'compliance:read',
        async () => (await import('./pages/compliance/FrameworksPage')).FrameworksPage,
      ),
      guarded(
        'compliance/frameworks/:id',
        'compliance:read',
        async () => (await import('./pages/compliance/FrameworkDetailPage')).FrameworkDetailPage,
      ),
      guarded(
        'compliance/controls',
        'compliance:read',
        async () => (await import('./pages/compliance/ControlsPage')).ControlsPage,
      ),
      guarded(
        'compliance/versions',
        'compliance:read',
        async () =>
          (await import('./pages/compliance/FrameworkVersionsPage')).FrameworkVersionsPage,
      ),
      guarded(
        'compliance/mappings',
        'compliance:read',
        async () => (await import('./pages/compliance/ControlMappingsPage')).ControlMappingsPage,
      ),
      guarded(
        'intelligence',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceOverviewPage')).IntelligenceOverviewPage,
      ),
      guarded(
        'intelligence/updates',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceItemsPage')).MicrosoftUpdatesPage,
      ),
      guarded(
        'intelligence/security-advisories',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceItemsPage')).SecurityAdvisoriesPage,
      ),
      guarded(
        'intelligence/deprecations',
        'intelligence:read',
        async () => (await import('./pages/intelligence/IntelligenceItemsPage')).DeprecationsPage,
      ),
      guarded(
        'intelligence/framework-updates',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceItemsPage')).FrameworkUpdatesPage,
      ),
      guarded(
        'intelligence/sources',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceSourcesPage')).IntelligenceSourcesPage,
      ),
      guarded(
        'intelligence/items/:id',
        'intelligence:read',
        async () =>
          (await import('./pages/intelligence/IntelligenceItemDetailPage'))
            .IntelligenceItemDetailPage,
      ),
      { path: 'settings', element: <SettingsIndexPage /> },
      {
        path: 'settings/ai-providers',
        lazy: async () => {
          const { AiProvidersPage } = await import('./pages/settings/AiProvidersPage');
          return {
            element: (
              <RequirePermission permission="ai-providers:manage">
                <AiProvidersPage />
              </RequirePermission>
            ),
          };
        },
      },
      {
        path: 'settings/mcp-servers',
        lazy: async () => {
          const { McpServersPage } = await import('./pages/settings/McpServersPage');
          return {
            element: (
              <RequirePermission permission="mcp-servers:manage">
                <McpServersPage />
              </RequirePermission>
            ),
          };
        },
      },
      {
        path: 'settings/assistant-profiles',
        lazy: async () => {
          const { AssistantProfilesPage } = await import('./pages/settings/AssistantProfilesPage');
          return {
            element: (
              <RequirePermission permission="profiles:manage">
                <AssistantProfilesPage />
              </RequirePermission>
            ),
          };
        },
      },
      {
        path: 'settings/application',
        lazy: async () => {
          const { ApplicationSettingsPage } =
            await import('./pages/settings/ApplicationSettingsPage');
          return {
            element: (
              <RequirePermission permission="settings:manage">
                <ApplicationSettingsPage />
              </RequirePermission>
            ),
          };
        },
      },
      {
        path: 'settings/audit-logs',
        lazy: async () => {
          const { AuditLogsPage } = await import('./pages/settings/AuditLogsPage');
          return {
            element: (
              <RequirePermission permission="audit:read">
                <AuditLogsPage />
              </RequirePermission>
            ),
          };
        },
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
