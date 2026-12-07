import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { IDS, adminUser, intelligenceSource, mockFetch, readerUser } from '../../test/fixtures';
import { IntelligenceSourcesPage } from './IntelligenceSourcesPage';

afterEach(() => vi.unstubAllGlobals());

describe('IntelligenceSourcesPage', () => {
  it('is read-only for readers', async () => {
    mockFetch({ 'GET /api/intelligence/sources': () => [intelligenceSource()] });
    renderWithProviders(<IntelligenceSourcesPage />, { user: readerUser() });
    expect(await screen.findByRole('table', { name: 'Intelligence sources' })).toBeInTheDocument();
    expect(screen.getByText('Disabled')).toBeInTheDocument();
    expect(screen.getByText(/first sync of a source records a baseline/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sync now/ })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit sync interval' })).toBeNull();
  });

  it('lets managers enable and sync a source and shows the sync result', async () => {
    let patched: unknown;
    mockFetch({
      'GET /api/intelligence/sources': () => [intelligenceSource()],
      [`PATCH /api/intelligence/sources/${IDS.intelligenceSource}`]: (init) => {
        patched = JSON.parse(String(init?.body));
        return intelligenceSource({ enabled: true });
      },
      [`POST /api/intelligence/sources/${IDS.intelligenceSource}/sync`]: () => ({
        fetched: 120,
        created: 120,
        changed: 0,
        unchanged: 0,
        removed: 0,
        notifications: 0,
      }),
    });
    const user = userEvent.setup();
    renderWithProviders(<IntelligenceSourcesPage />, { user: adminUser() });
    await user.click(await screen.findByRole('switch', { name: 'Microsoft 365 roadmap enabled' }));
    await vi.waitFor(() => expect(patched).toEqual({ enabled: true }));

    await user.click(screen.getByRole('button', { name: /Sync now/ }));
    expect(await screen.findByText('Sync finished: Microsoft 365 roadmap')).toBeInTheDocument();
    expect(
      screen.getByText(
        /120 fetched · 120 new · 0 changed · 0 unchanged · 0 removed · 0 notifications/,
      ),
    ).toBeInTheDocument();
  });
});
