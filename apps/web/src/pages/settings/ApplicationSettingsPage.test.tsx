import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { IDS, adminUser, aiModel, applicationSettings, mockFetch } from '../../test/fixtures';
import { ApplicationSettingsPage } from './ApplicationSettingsPage';

afterEach(() => vi.unstubAllGlobals());

const profile = {
  id: '7c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  key: 'general',
  name: 'General',
};

describe('ApplicationSettingsPage embedding model', () => {
  it('lists only embedding models and saves the selection', async () => {
    let patched: unknown;
    mockFetch({
      'GET /api/admin/settings': () => applicationSettings(),
      'GET /api/assistant/profiles': () => [profile],
      'GET /api/admin/ai-models': () => [
        aiModel(),
        aiModel({
          id: IDS.embeddingModel,
          displayName: 'Embeddings small',
          deploymentName: 'text-embedding-3-small',
          purpose: 'embedding',
          isDefault: false,
        }),
      ],
      'PATCH /api/admin/settings': (init) => {
        patched = JSON.parse(String(init?.body));
        return applicationSettings({ embeddingModelId: IDS.embeddingModel });
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<ApplicationSettingsPage />, { user: adminUser() });

    const dropdown = await screen.findByRole('combobox', {
      name: /Embedding model for semantic search/,
    });
    expect(dropdown).toHaveTextContent('None — full-text search only');
    expect(screen.getByText(/requires re-indexing all knowledge documents/)).toBeInTheDocument();

    await user.click(dropdown);
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['None — full-text search only', 'Embeddings small (Azure OpenAI)']);
    expect(options.join(' ')).not.toContain('GPT');

    await user.click(screen.getByRole('option', { name: 'Embeddings small (Azure OpenAI)' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(patched).toMatchObject({ embeddingModelId: IDS.embeddingModel }));
  });
});
