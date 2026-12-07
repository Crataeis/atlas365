import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { PERMISSIONS } from '@atlas365/shared-types';
import { renderWithProviders } from '../../test/render';
import { AppNavigation } from './AppNavigation';
import { buildNavigation, selectedNavValue } from './navigationModel';

function renderNav(permissions: readonly string[]) {
  return renderWithProviders(
    <AppNavigation permissions={permissions} type="inline" open onOpenChange={() => undefined} />,
  );
}

describe('AppNavigation', () => {
  it('hides settings for users without admin permissions', () => {
    renderNav(['assistant:use', 'conversations:read-own']);
    expect(screen.getByText('Overview')).toBeInTheDocument();
    expect(screen.getByText('New conversation')).toBeInTheDocument();
    expect(screen.getByText('Conversation history')).toBeInTheDocument();
    expect(screen.queryByText('Settings')).toBeNull();
    expect(screen.queryByText('AI providers')).toBeNull();
    expect(screen.queryByText('Audit logs')).toBeNull();
  });

  it('shows only the settings items the user is permitted to open', () => {
    renderNav(['assistant:use', 'audit:read', 'mcp-servers:manage']);
    expect(screen.getByText('Settings')).toBeInTheDocument();
    expect(screen.getByText('Audit logs')).toBeInTheDocument();
    expect(screen.getByText('MCP servers')).toBeInTheDocument();
    expect(screen.queryByText('AI providers')).toBeNull();
    expect(screen.queryByText('Assistant profiles')).toBeNull();
    expect(screen.queryByText('Application settings')).toBeNull();
  });

  it('shows every settings item for administrators and no future modules', () => {
    renderNav(PERMISSIONS);
    for (const label of [
      'AI providers',
      'MCP servers',
      'Assistant profiles',
      'Application settings',
      'Audit logs',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByText(/Architecture/)).toBeNull();
  });

  it('settings:read alone does not reveal settings', () => {
    expect(buildNavigation(['settings:read']).map((g) => g.id)).toEqual(['home', 'assistant']);
  });

  it('shows the Knowledge and Compliance Centers between the assistant and settings', () => {
    expect(buildNavigation(PERMISSIONS).map((g) => g.id)).toEqual([
      'home',
      'assistant',
      'knowledge',
      'compliance',
      'intelligence',
      'settings',
    ]);
  });

  it('shows the Knowledge Center and Compliance Center only with their read permissions', () => {
    renderNav(['assistant:use', 'knowledge:read']);
    const knowledge = screen.getByRole('group', { name: 'Knowledge Center' });
    for (const label of [
      'Documents',
      'Knowledge sources',
      'Knowledge domains',
      'Ingestion history',
    ]) {
      expect(within(knowledge).getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByRole('group', { name: 'Compliance Center' })).toBeNull();
    expect(screen.queryByText('Frameworks')).toBeNull();
  });

  it('shows the Compliance Center for compliance readers', () => {
    renderNav(['assistant:use', 'compliance:read']);
    const compliance = screen.getByRole('group', { name: 'Compliance Center' });
    for (const label of ['Frameworks', 'Controls', 'Framework versions', 'Control mappings']) {
      expect(within(compliance).getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByRole('group', { name: 'Knowledge Center' })).toBeNull();
  });

  it('hides the centers without their permissions', () => {
    renderNav(['assistant:use', 'conversations:read-own']);
    expect(screen.queryByText('Knowledge Center')).toBeNull();
    expect(screen.queryByText('Compliance Center')).toBeNull();
    expect(screen.queryByText('Intelligence Center')).toBeNull();
  });

  it('shows the Intelligence Center with intelligence:read', () => {
    renderNav(['assistant:use', 'intelligence:read']);
    const intelligence = screen.getByRole('group', { name: 'Intelligence Center' });
    for (const label of [
      'Overview',
      'Microsoft updates',
      'Security advisories',
      'Deprecations',
      'Framework updates',
      'Sources',
    ]) {
      expect(within(intelligence).getByText(label)).toBeInTheDocument();
    }
    expect(screen.queryByRole('group', { name: 'Knowledge Center' })).toBeNull();
  });

  it('maps paths to the selected item', () => {
    expect(selectedNavValue('/')).toBe('overview');
    expect(selectedNavValue('/assistant/0b6f2c1e-7a3d-4c5e-9f10-1a2b3c4d5e6f')).toBe('assistant');
    expect(selectedNavValue('/assistant/history')).toBe('history');
    expect(selectedNavValue('/settings/audit-logs')).toBe('audit');
    expect(selectedNavValue('/knowledge/documents/0b6f2c1e-7a3d-4c5e-9f10-1a2b3c4d5e6f')).toBe(
      'documents',
    );
    expect(selectedNavValue('/compliance/frameworks/0b6f2c1e-7a3d-4c5e-9f10-1a2b3c4d5e6f')).toBe(
      'frameworks',
    );
    expect(selectedNavValue('/compliance/versions')).toBe('framework-versions');
    expect(selectedNavValue('/intelligence')).toBe('intelligence-overview');
    expect(selectedNavValue('/intelligence/security-advisories')).toBe('intelligence-advisories');
    expect(selectedNavValue('/intelligence/items/a2b3c4d5-e6f7-4a8b-9c0d-1e2f3a4b5c6d')).toBe(
      'intelligence-overview',
    );
    expect(selectedNavValue('/knowledge/sourcesx')).toBe('');
  });
});
