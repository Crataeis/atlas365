import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import type { AiModel, AssistantProfile, Conversation, CurrentUser } from '@atlas365/shared-types';
import { AuthGate } from './auth/AuthGate';
import { createQueryClient } from './queryClient';
import { routes } from './routes';
import { AppThemeProvider } from './theme/ThemeContext';
import {
  IDS,
  activity,
  citation,
  message,
  sse,
  streamResponse,
  verification,
} from './test/fixtures';

afterEach(() => vi.unstubAllGlobals());

const user: CurrentUser = {
  id: '6b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e',
  displayName: 'Megan Bowen',
  email: 'megan@contoso.test',
  roles: ['Engineer'],
  permissions: ['assistant:use', 'conversations:read-own'],
  authMode: 'development',
};

const profile: AssistantProfile = {
  id: '7c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
  key: 'general',
  name: 'General',
  description: '',
  instructions: 'x',
  complianceAnalysis: 'auto',
  language: 'auto',
  maxEvidenceItems: 8,
  fetchFullArticles: 1,
  temperature: null,
  defaultModelId: null,
  enabled: true,
  isBuiltIn: true,
  sortOrder: 0,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const model: AiModel = {
  id: '8d4e5f6a-7b8c-4d9e-8f1a-2b3c4d5e6f70',
  providerId: '9e5f6a7b-8c9d-4e0f-9a2b-3c4d5e6f7081',
  providerName: 'Azure OpenAI',
  displayName: 'GPT',
  deploymentName: 'gpt',
  purpose: 'chat',
  supportsStructuredOutput: true,
  maxOutputTokens: null,
  inputCostPerMillionTokens: null,
  outputCostPerMillionTokens: null,
  isDefault: true,
  enabled: true,
  available: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const conversation: Conversation = {
  id: IDS.conversation,
  title: 'New conversation',
  profileKey: 'general',
  modelId: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

type Handler = (init: RequestInit | undefined) => Response | Promise<Response>;

function mockApi(handlers: Record<string, Handler>) {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const base: Record<string, Handler> = {
    'GET /api/auth/config': () =>
      json({ mode: 'development', tenantId: null, spaClientId: null, apiScope: null }),
    'GET /api/me': () => json(user),
    'GET /api/conversations?limit=50&offset=0': () => json({ items: [], total: 0 }),
    'GET /api/assistant/profiles': () => json([profile]),
    'GET /api/assistant/models': () => json([]),
  };
  const all = { ...base, ...handlers };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url}`;
    const handler = all[key];
    return handler
      ? handler(init)
      : json({ statusCode: 404, error: 'Not Found', message: `No mock for ${key}` }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, json };
}

function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppThemeProvider>
      <QueryClientProvider client={createQueryClient()}>
        <AuthGate>
          <RouterProvider router={router} />
        </AuthGate>
      </QueryClientProvider>
    </AppThemeProvider>,
  );
  return router;
}

describe('App', () => {
  it('shows the shell with development authentication and hides settings for non-admins', async () => {
    mockApi({
      'GET /api/overview': () =>
        new Response(
          JSON.stringify({
            components: [
              {
                name: 'Database',
                status: 'ok',
                detail: null,
                checkedAt: '2026-12-01T10:00:00.000Z',
              },
            ],
            stats: null,
            version: '0.1.0',
            environment: 'development',
          }),
        ),
    });
    renderApp('/');
    expect(await screen.findByText('Development authentication')).toBeInTheDocument();
    expect(await screen.findByText('Database')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(screen.queryByText('Usage')).toBeNull();
    expect(screen.getByText('Megan Bowen')).toBeInTheDocument();
    expect(screen.queryByText('Settings')).toBeNull();
  });

  it('explains that an administrator must configure a model when none is available', async () => {
    mockApi({});
    renderApp('/assistant');
    expect(await screen.findByText('No AI model is available')).toBeInTheDocument();
    expect(screen.getByText(/An administrator must configure an AI provider/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
  });

  it('creates a conversation, streams the answer and renders citations, sources and verification', async () => {
    const userMessage = message({
      id: IDS.user,
      role: 'user',
      content: 'How do I require MFA?',
      researchRunId: null,
    });
    const cited = citation({ index: 1, title: 'Require MFA for all users', cited: true });
    const final = message({
      content: 'Create a Conditional Access policy [1].',
      citations: [cited, citation({ index: 2, title: 'Security defaults', cited: false })],
      verification: verification({
        sources: [
          {
            source: 'microsoft-learn',
            label: 'Microsoft Learn',
            status: 'verified',
            detail: '2 articles',
          },
        ],
        citationValidation: {
          validCitationMarkers: 1,
          invalidCitationMarkersRemoved: [],
          citedStatements: 1,
          uncitedStatements: 0,
          unverifiedLinksRemoved: [],
          unverifiedControlIdentifiers: [],
        },
      }),
    });
    const body = [
      sse({
        type: 'run.started',
        runId: IDS.run,
        conversationId: IDS.conversation,
        userMessage,
        assistantMessageId: IDS.assistant,
      }),
      sse({
        type: 'activity',
        activity: activity({
          id: 'a1',
          status: 'completed',
          finishedAt: '2026-12-01T10:00:01.000Z',
        }),
      }),
      sse({ type: 'evidence', citations: final.citations.map((c) => ({ ...c, cited: false })) }),
      sse({ type: 'delta', text: 'Create a Conditional Access policy [1].' }),
      sse({ type: 'completed', message: final }),
    ].join('');
    let createdBody: unknown;
    let sentBody: unknown;
    const { json } = mockApi({
      'GET /api/assistant/models': () => json([model]),
      'POST /api/conversations': (init) => {
        createdBody = JSON.parse(String(init?.body));
        return json(conversation, 201);
      },
      [`POST /api/conversations/${IDS.conversation}/messages`]: (init) => {
        sentBody = JSON.parse(String(init?.body));
        return streamResponse([body]);
      },
      [`GET /api/conversations/${IDS.conversation}`]: () =>
        json({ ...conversation, messages: [userMessage, final] }),
    });

    const router = renderApp('/assistant');
    const textbox = await screen.findByRole('textbox');
    await screen.findByText('Default (GPT)');
    await userEvent.type(textbox, 'How do I require MFA?{Enter}');

    expect(
      await screen.findByRole('button', { name: 'Source 1: Require MFA for all users' }),
    ).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/assistant/${IDS.conversation}`);
    expect(createdBody).toEqual({});
    expect(sentBody).toEqual({ content: 'How do I require MFA?' });
    expect(screen.getByText('How do I require MFA?')).toBeInTheDocument();
    expect(
      within(screen.getByRole('list', { name: 'Retrieved but not cited' })).getByText(
        /Security defaults/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText(/1 of 1 statement cited/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Research activity (1 step)' })).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: 'Source 1: Require MFA for all users' }),
    );
    expect(await screen.findByRole('link', { name: 'Open original source' })).toHaveAttribute(
      'target',
      '_blank',
    );
  });
});
