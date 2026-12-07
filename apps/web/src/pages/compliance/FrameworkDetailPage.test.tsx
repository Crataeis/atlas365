import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { renderWithProviders } from '../../test/render';
import { IDS, complianceFramework, mockFetch, readerUser } from '../../test/fixtures';
import { FrameworkDetailPage } from './FrameworkDetailPage';

afterEach(() => vi.unstubAllGlobals());

describe('FrameworkDetailPage', () => {
  it('loads the framework by id and links its versions to their controls', async () => {
    const fetchMock = mockFetch({
      [`GET /api/compliance/frameworks/${IDS.framework}`]: () => complianceFramework(),
    });
    renderWithProviders(
      <Routes>
        <Route path="/compliance/frameworks/:id" element={<FrameworkDetailPage />} />
      </Routes>,
      { route: `/compliance/frameworks/${IDS.framework}`, user: readerUser() },
    );
    expect(await screen.findByRole('heading', { name: 'NIST SP 800-53' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /1.?189 controls/ })).toHaveAttribute(
      'href',
      `/compliance/controls?frameworkVersionId=${IDS.frameworkVersion}`,
    );
    expect(screen.queryByRole('button', { name: 'Import version' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/compliance/frameworks', expect.anything());
  });
});
