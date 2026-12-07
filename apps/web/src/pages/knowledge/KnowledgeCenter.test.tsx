import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/render';
import {
  IDS,
  adminUser,
  knowledgeDocument,
  knowledgeSource,
  mockFetch,
  readerUser,
} from '../../test/fixtures';
import { DocumentsPage } from './DocumentsPage';
import { KnowledgeSourcesPage } from './KnowledgeSourcesPage';

afterEach(() => vi.unstubAllGlobals());

const sources = [
  knowledgeSource(),
  knowledgeSource({
    id: IDS.frameworkSource,
    name: 'NIST SP 800-53 content',
    category: 'compliance-framework',
    classification: 'public',
  }),
];

function mockKnowledgeApi() {
  return mockFetch({
    'GET /api/knowledge/sources': () => sources,
    'GET /api/knowledge/documents': () => ({ items: [knowledgeDocument()], total: 1 }),
  });
}

describe('Knowledge Center permissions', () => {
  it('shows documents read-only to readers', async () => {
    mockKnowledgeApi();
    renderWithProviders(<DocumentsPage />, { user: readerUser() });
    expect(await screen.findByText('Mailbox migration runbook')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upload document/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Re-index' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    // The test search panel is available to every reader.
    expect(screen.getByRole('button', { name: 'Search' })).toBeInTheDocument();
  });

  it('shows upload and document actions to knowledge managers', async () => {
    mockKnowledgeApi();
    renderWithProviders(<DocumentsPage />, { user: adminUser() });
    expect(await screen.findByText('Mailbox migration runbook')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Upload document/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Re-index' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('hides source actions from readers and keeps framework sources read-only for managers', async () => {
    mockKnowledgeApi();
    const { unmount } = renderWithProviders(<KnowledgeSourcesPage />, { user: readerUser() });
    expect(await screen.findByRole('table', { name: 'Knowledge sources' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add source' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
    unmount();

    renderWithProviders(<KnowledgeSourcesPage />, { user: adminUser() });
    const own = await screen.findByRole('table', { name: 'Knowledge sources' });
    expect(screen.getByRole('button', { name: 'Add source' })).toBeInTheDocument();
    expect(within(own).getByText('IT runbooks')).toBeInTheDocument();
    expect(within(own).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(within(own).queryByText('NIST SP 800-53 content')).toBeNull();

    const framework = screen.getByRole('table', { name: 'Compliance framework sources' });
    expect(within(framework).getByText('NIST SP 800-53 content')).toBeInTheDocument();
    expect(within(framework).queryByRole('button')).toBeNull();
  });
});
