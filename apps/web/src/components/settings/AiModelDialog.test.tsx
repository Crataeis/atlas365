import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AiProvider } from '@atlas365/shared-types';
import { renderWithProviders } from '../../test/render';
import { IDS, aiModel, mockFetch } from '../../test/fixtures';
import { AiModelDialog } from './AiModelDialog';

afterEach(() => vi.unstubAllGlobals());

const provider = {
  id: IDS.provider,
  name: 'Azure OpenAI',
  type: 'azure-openai',
} as AiProvider;

describe('AiModelDialog purpose', () => {
  it('creates an embedding model and explains the required dimensions', async () => {
    let body: unknown;
    mockFetch({
      'POST /api/admin/ai-models': (init) => {
        body = JSON.parse(String(init?.body));
        return aiModel({ purpose: 'embedding', displayName: 'Embeddings' });
      },
    });
    const onClose = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<AiModelDialog model={null} providers={[provider]} onClose={onClose} />);

    await user.click(screen.getByRole('radio', { name: /Embedding/ }));
    expect(screen.getByText(/must output 1536 dimensions/)).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Default model' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: /Display name/ }), 'Embeddings');
    await user.type(
      screen.getByRole('textbox', { name: /Deployment name/ }),
      'text-embedding-3-small',
    );
    await user.click(screen.getByRole('button', { name: 'Add model' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(body).toMatchObject({
      providerId: IDS.provider,
      purpose: 'embedding',
      deploymentName: 'text-embedding-3-small',
      isDefault: false,
    });
  });

  it('does not allow changing the purpose of an existing model', () => {
    mockFetch({});
    renderWithProviders(
      <AiModelDialog model={aiModel()} providers={[provider]} onClose={() => undefined} />,
    );
    expect(screen.getByRole('radio', { name: /Chat/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: /Embedding/ })).toBeDisabled();
    expect(screen.getByText('The purpose of a model cannot be changed.')).toBeInTheDocument();
  });
});
