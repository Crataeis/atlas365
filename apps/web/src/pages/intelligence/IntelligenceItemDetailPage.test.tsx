import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/render';
import {
  IDS,
  impactAssessment,
  intelligenceItemDetail,
  mockFetch,
  readerUser,
} from '../../test/fixtures';
import { IntelligenceItemDetailPage } from './IntelligenceItemDetailPage';

afterEach(() => vi.unstubAllGlobals());

function renderPage() {
  return renderWithProviders(
    <Routes>
      <Route path="/intelligence/items/:id" element={<IntelligenceItemDetailPage />} />
    </Routes>,
    { route: `/intelligence/items/${IDS.intelligenceItem}`, user: readerUser() },
  );
}

describe('IntelligenceItemDetailPage', () => {
  it('shows source and Atlas365 dates and generates an impact assessment with a progress state', async () => {
    let generated = false;
    let release: () => void = () => undefined;
    mockFetch({
      [`GET /api/intelligence/items/${IDS.intelligenceItem}`]: () =>
        intelligenceItemDetail({ assessments: generated ? [impactAssessment()] : [] }),
      [`POST /api/intelligence/items/${IDS.intelligenceItem}/assessments`]: () =>
        new Promise((resolve) => {
          release = () => {
            generated = true;
            resolve(impactAssessment());
          };
        }),
      'GET /api/knowledge/domains': () => [],
    });
    const user = userEvent.setup();
    renderPage();

    const dates = await screen.findByRole('region', { name: 'Dates' });
    expect(within(dates).getByText('Published (source)')).toBeInTheDocument();
    expect(within(dates).getByText('Not provided by source')).toBeInTheDocument();
    expect(within(dates).getByText('First seen (Atlas365)')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open at Microsoft 365 roadmap/ })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(
      screen.getByText('No impact assessment has been generated for this item.'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Generate impact assessment' }));
    expect(await screen.findByText('Generating impact assessment…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Generate impact assessment' })).toBeDisabled();

    release();
    expect(
      await screen.findByRole('article', { name: 'AI-generated impact assessment' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Generating impact assessment…')).toBeNull();
  });
});
