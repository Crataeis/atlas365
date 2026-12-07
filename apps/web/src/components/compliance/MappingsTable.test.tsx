import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/render';
import { adminUser, controlMapping, mockFetch, readerUser } from '../../test/fixtures';
import { ControlMappingsPage } from '../../pages/compliance/ControlMappingsPage';
import { MappingOriginBadge } from './complianceMeta';
import { MappingsTable } from './MappingsTable';

afterEach(() => vi.unstubAllGlobals());

const official = controlMapping({ id: '9a1b2c3d-4e5f-4a6b-8c7d-000000000001', origin: 'official' });
const organisation = controlMapping({
  id: '9a1b2c3d-4e5f-4a6b-8c7d-000000000002',
  origin: 'organisation',
  sourceReference: null,
});
const suggestion = controlMapping({
  id: '9a1b2c3d-4e5f-4a6b-8c7d-000000000003',
  origin: 'suggested-ai',
  status: 'approved',
  sourceReference: null,
  rationale: 'Both controls cover account reviews.',
});

function rowOf(text: string): HTMLElement {
  const row = screen.getByText(text).closest('tr');
  if (!row) throw new Error(`No row for ${text}`);
  return row;
}

describe('mapping origin badges', () => {
  it('labels every origin distinctly and never styles an AI suggestion as official', () => {
    renderWithProviders(
      <>
        <MappingOriginBadge origin="official" />
        <MappingOriginBadge origin="organisation" />
        <MappingOriginBadge origin="suggested-ai" />
      </>,
    );
    const officialBadge = screen.getByText('Official (publisher)');
    const organisationBadge = screen.getByText('Organisation');
    const aiBadge = screen.getByText('AI suggestion — not official');
    expect(aiBadge.className).not.toBe(officialBadge.className);
    expect(organisationBadge.className).not.toBe(officialBadge.className);
    expect(aiBadge.className).not.toBe(organisationBadge.className);
  });

  it('shows the origin of each mapping, also for an approved AI suggestion', () => {
    renderWithProviders(
      <MappingsTable mappings={[official, organisation, suggestion]} canManage={false} />,
    );
    const aiRow = rowOf('Both controls cover account reviews.');
    expect(within(aiRow).getByText('AI suggestion — not official')).toBeInTheDocument();
    expect(within(aiRow).queryByText('Official (publisher)')).toBeNull();
    expect(within(aiRow).getByText('Approved')).toBeInTheDocument();
    expect(screen.getAllByText('Official (publisher)')).toHaveLength(1);
    expect(screen.getAllByText('Organisation')).toHaveLength(1);
    // Readers get no review actions.
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('offers review actions only to compliance managers', async () => {
    const proposed = controlMapping({
      origin: 'suggested-ai',
      status: 'proposed',
      sourceReference: null,
    });
    mockFetch({ 'GET /api/compliance/mappings': () => ({ items: [proposed], total: 1 }) });
    const { unmount } = renderWithProviders(<ControlMappingsPage />, { user: readerUser() });
    expect(await screen.findByText('AI suggestion — not official')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add mapping' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    unmount();

    renderWithProviders(<ControlMappingsPage />, { user: adminUser() });
    expect(await screen.findByText('AI suggestion — not official')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add mapping' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument();
  });
});
