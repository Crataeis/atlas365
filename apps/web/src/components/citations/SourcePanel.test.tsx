import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../test/render';
import { citation } from '../../test/fixtures';
import { SourceDetails, SourcePanel } from './SourcePanel';
import { SourcesList } from './SourcesList';
import { CitationContext } from './CitationContext';

describe('SourceDetails', () => {
  it('shows the evidence fields and a safe link to the original source', () => {
    renderWithProviders(
      <SourceDetails
        citation={citation({
          title: 'BIO2 control 8.2',
          publisher: 'Rijksoverheid',
          sourceKind: 'compliance-bio2',
          section: 'Access control',
          pageNumber: 42,
          controlId: '8.2.1',
          frameworkVersion: '2.0',
          flags: ['preview', 'licensing'],
          excerpt: 'Access rights are reviewed periodically.',
          publishedAt: null,
          url: 'https://example.org/bio2',
        })}
      />,
    );
    expect(screen.getByText('BIO2 control 8.2')).toBeInTheDocument();
    expect(screen.getByText('Rijksoverheid')).toBeInTheDocument();
    expect(screen.getByText('Access control')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('8.2.1')).toBeInTheDocument();
    expect(screen.getByText('2.0')).toBeInTheDocument();
    expect(screen.getByText('Preview')).toBeInTheDocument();
    expect(screen.getByText('Licensing')).toBeInTheDocument();
    expect(screen.getByText('Documentation')).toBeInTheDocument();
    expect(screen.getByText('Access rights are reviewed periodically.')).toBeInTheDocument();
    expect(screen.getByText('Not provided by source')).toBeInTheDocument();
    expect(screen.getByText('microsoft_docs_search on Microsoft Learn')).toBeInTheDocument();

    const open = screen.getByRole('link', { name: 'Open original source' });
    expect(open).toHaveAttribute('href', 'https://example.org/bio2');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('does not link non-http URLs', () => {
    renderWithProviders(<SourceDetails citation={citation({ url: 'javascript:alert(1)' })} />);
    expect(screen.queryByRole('link', { name: 'Open original source' })).toBeNull();
  });

  it('is shown in a drawer that can be closed', async () => {
    const onClose = vi.fn();
    renderWithProviders(<SourcePanel citation={citation({ index: 3 })} onClose={onClose} />);
    expect(await screen.findByText('Source [3]')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close source panel' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('SourceDetails links and compliance metadata', () => {
  const documentPath = '/knowledge/documents/6a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d';

  it('renders an app-relative citation URL as an in-app router link', async () => {
    renderWithProviders(
      <Routes>
        <Route
          path="/"
          element={
            <SourceDetails
              citation={citation({
                sourceKind: 'internal-knowledge',
                publisher: 'Contoso IT',
                url: documentPath,
              })}
            />
          }
        />
        <Route path="/knowledge/documents/:id" element={<p>Document detail page</p>} />
      </Routes>,
    );
    const open = screen.getByRole('link', { name: 'Open in Atlas365' });
    expect(open).toHaveAttribute('href', documentPath);
    expect(open).not.toHaveAttribute('target');
    expect(screen.queryByRole('link', { name: 'Open original source' })).toBeNull();
    expect(screen.getByRole('link', { name: documentPath })).toHaveAttribute('href', documentPath);

    await userEvent.click(open);
    expect(await screen.findByText('Document detail page')).toBeInTheDocument();
  });

  it('does not treat protocol-relative URLs as internal links', () => {
    renderWithProviders(<SourceDetails citation={citation({ url: '//evil.example/x' })} />);
    expect(screen.queryByRole('link', { name: 'Open in Atlas365' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open original source' })).toBeNull();
  });

  it('shows the control and framework version of compliance citations prominently', () => {
    renderWithProviders(
      <SourceDetails
        citation={citation({
          sourceKind: 'compliance-nist',
          title: 'Account Management',
          publisher: 'NIST',
          controlId: 'AC-2',
          frameworkVersion: 'Rev. 5',
          url: '/compliance/frameworks/7a1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d',
        })}
      />,
    );
    const identity = screen.getByLabelText('Source identification');
    expect(within(identity).getByText('NIST')).toBeInTheDocument();
    expect(within(identity).getByText('Control AC-2')).toBeInTheDocument();
    expect(within(identity).getByText('Version Rev. 5')).toBeInTheDocument();
  });
});

describe('SourcesList', () => {
  it('labels each source with its kind', () => {
    renderWithProviders(
      <SourcesList
        citations={[
          citation({ index: 1, title: 'Learn article' }),
          citation({
            index: 2,
            title: 'BIO2 control',
            sourceKind: 'compliance-bio2',
            controlId: '5.18.1',
            frameworkVersion: '1.0',
          }),
          citation({ index: 3, title: 'Password policy', sourceKind: 'organisation-policies' }),
          citation({ index: 4, title: 'Runbook', sourceKind: 'internal-knowledge' }),
        ]}
      />,
    );
    expect(
      screen.getByRole('button', { name: /Microsoft Learn.*Learn article/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /BIO2.*5\.18\.1.*BIO2 control.*version 1\.0/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Organisation policy.*Password policy/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Internal knowledge.*Runbook/ })).toBeInTheDocument();
  });

  it('lists cited sources first and uncited ones separately', async () => {
    const openCitation = vi.fn();
    const uncited = citation({ index: 1, title: 'Uncited article', cited: false });
    const cited = citation({ index: 2, title: 'Cited article', cited: true });
    renderWithProviders(
      <CitationContext.Provider value={{ openCitation }}>
        <SourcesList citations={[uncited, cited]} />
      </CitationContext.Provider>,
    );
    const citedList = screen.getByRole('list', { name: 'Cited sources' });
    const uncitedList = screen.getByRole('list', { name: 'Retrieved but not cited' });
    expect(citedList).toHaveTextContent('Cited article');
    expect(uncitedList).toHaveTextContent('Uncited article');
    await userEvent.click(screen.getByRole('button', { name: /Cited article/ }));
    expect(openCitation).toHaveBeenCalledWith(cited);
  });
});
